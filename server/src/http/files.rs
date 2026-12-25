//! The editor build, character files and library files.

use std::{
    path::{Component, Path, PathBuf},
    sync::Arc,
};

use axum::{
    extract::{Request, State},
    http::{HeaderMap, HeaderValue, Method, StatusCode, Uri, header},
    response::{IntoResponse, Response},
};

use super::{
    guard::is_same_page,
    response::{BINARY, FOREVER, bytes},
};
use crate::{catalog::Pin, state::AppState};

// The editor talks to Companion on these ports only.
const CONTENT_POLICY: &str = "frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'; connect-src 'self' data: blob: http://127.0.0.1:5868 ws://127.0.0.1:5867 ws://127.0.0.1:15867 ws://127.0.0.1:25867";

/// Serves every path that is not an API route.
pub async fn serve(State(state): State<Arc<AppState>>, request: Request) -> Response {
    let head = request.method() == Method::HEAD;
    let mut response = if head || request.method() == Method::GET {
        find(&state, request.uri(), request.headers()).await.unwrap_or_else(IntoResponse::into_response)
    } else {
        (StatusCode::METHOD_NOT_ALLOWED, [(header::ALLOW, "GET, HEAD")]).into_response()
    };
    response.headers_mut().insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    if !response.status().is_success() {
        response.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    }
    if head { without_body(response) } else { response }
}

// The length still describes the file, as HTTP asks for.
fn without_body(response: Response) -> Response {
    use axum::body::HttpBody;
    let length = response.body().size_hint().exact();
    let (mut parts, _) = response.into_parts();
    if let Some(length) = length {
        parts.headers.insert(header::CONTENT_LENGTH, length.into());
    }
    Response::from_parts(parts, axum::body::Body::empty())
}

async fn find(state: &AppState, uri: &Uri, headers: &HeaderMap) -> Result<Response, StatusCode> {
    let path = decode(uri.path()).ok_or(StatusCode::NOT_FOUND)?;
    if let Some(pin) = state.catalog.routes.get(&path) {
        if !is_same_page(headers, false) {
            return Err(StatusCode::FORBIDDEN);
        }
        return character_file(pin, &state.objects, &path).await;
    }
    let key = match path.as_str() {
        "/" => "index.html",
        "/editor" => "editor.html",
        other => other.strip_prefix('/').ok_or(StatusCode::NOT_FOUND)?,
    };
    if key.starts_with("library/") {
        let pin = state.catalog.library.get(key).ok_or(StatusCode::NOT_FOUND)?;
        let data = verified(pin, &state.library).await?;
        return Ok(([(header::CACHE_CONTROL, FOREVER)], bytes(BINARY, data)).into_response());
    }
    site_file(&state.site, key).await
}

async fn character_file(pin: &Pin, objects: &Path, path: &str) -> Result<Response, StatusCode> {
    let data = verified(pin, objects).await.inspect_err(|_| {
        eprintln!("Character file {path} is missing or damaged. Restart Humanoit to prepare it again.");
    })?;
    let content_type = if path.ends_with("/manifest.json") { "application/json" } else { BINARY };
    let headers = [("cache-control", "private, no-store"), ("cross-origin-resource-policy", "same-origin")];
    Ok((headers, bytes(content_type, data)).into_response())
}

async fn verified(pin: &Pin, folder: &Path) -> Result<Vec<u8>, StatusCode> {
    let (pin, folder) = (pin.clone(), folder.to_owned());
    let data = tokio::task::spawn_blocking(move || pin.read(&folder)).await;
    data.ok().flatten().ok_or(StatusCode::BAD_GATEWAY)
}

async fn site_file(site: &Path, key: &str) -> Result<Response, StatusCode> {
    let file = site_path(site, key).ok_or(StatusCode::NOT_FOUND)?;
    // A link inside the build could lead out of it.
    let real = tokio::fs::canonicalize(&file).await.map_err(|_| StatusCode::NOT_FOUND)?;
    if real != file {
        return Err(StatusCode::NOT_FOUND);
    }
    let data = tokio::fs::read(&file).await.map_err(|_| StatusCode::NOT_FOUND)?;
    let headers = [
        ("cache-control", if key.starts_with("assets/") { FOREVER } else { "no-cache" }),
        ("referrer-policy", "no-referrer"),
        ("content-security-policy", CONTENT_POLICY),
    ];
    Ok((headers, bytes(content_type(&file), data)).into_response())
}

fn site_path(site: &Path, key: &str) -> Option<PathBuf> {
    let relative = Path::new(key);
    let safe = !key.contains('\0')
        && key.split(['/', '\\']).all(|part| !part.is_empty() && !part.starts_with('.'))
        && relative.components().all(|part| matches!(part, Component::Normal(_)));
    safe.then(|| site.join(relative))
}

fn content_type(path: &Path) -> &'static str {
    match path.extension().and_then(|extension| extension.to_str()) {
        Some("js") => "text/javascript",
        Some("zip") => "application/zip",
        Some("html") => "text/html; charset=utf-8",
        Some("css") => "text/css",
        Some("wasm") => "application/wasm",
        Some("json") => "application/json",
        Some("txt") => "text/plain; charset=utf-8",
        Some("png") => "image/png",
        Some("webp") => "image/webp",
        Some("jpg") => "image/jpeg",
        Some("woff") => "font/woff",
        Some("woff2") => "font/woff2",
        Some("svg") => "image/svg+xml",
        _ => BINARY,
    }
}

fn decode(path: &str) -> Option<String> {
    let mut out = Vec::with_capacity(path.len());
    let mut rest = path.as_bytes();
    while let Some((&byte, after)) = rest.split_first() {
        if byte == b'%' {
            let (hex, after) = after.split_at_checked(2)?;
            out.push(u8::from_str_radix(std::str::from_utf8(hex).ok()?, 16).ok()?);
            rest = after;
        } else {
            out.push(byte);
            rest = after;
        }
    }
    String::from_utf8(out).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn escaped_paths_are_decoded_once() {
        assert_eq!(decode("/a%20b/%D0%90").as_deref(), Some("/a b/А"));
        assert_eq!(decode("/%252e").as_deref(), Some("/%2e"));
    }

    #[test]
    fn incomplete_escapes_are_refused() {
        for bad in ["/%", "/%2", "/%zz", "/%ff", "/%é"] {
            assert_eq!(decode(bad), None, "{bad}");
        }
    }

    #[test]
    fn a_path_cannot_leave_the_site() {
        for bad in ["../a", "a/../b", ".env", "a/.git", "a//b", "a\\..\\b", "", "a\0"] {
            assert_eq!(site_path(Path::new("/site"), bad), None, "{bad:?}");
        }
    }
}
