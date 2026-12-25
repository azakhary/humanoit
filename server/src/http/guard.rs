//! Only pages on this computer may use the backend. Any website can send
//! requests to localhost, so the port alone is no protection.

use axum::{
    extract::Request,
    http::{HeaderMap, HeaderValue, Method, header},
    middleware::Next,
    response::{IntoResponse, Response},
};

use crate::Error;

const LOCAL_NAMES: [&str; 3] = ["localhost", "127.0.0.1", "[::1]"];

/// Stops project requests that do not come from the local editor.
pub async fn local_editor(request: Request, next: Next) -> Response {
    let headers = request.headers();
    let writing = request.method() != Method::GET;
    let allowed = is_same_page(headers, writing) && (is_editor(headers) || is_thumbnail(&request));
    let mut response = if allowed { next.run(request).await } else { Error::NotLocal.into_response() };
    let headers = response.headers_mut();
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    headers.insert("cross-origin-resource-policy", HeaderValue::from_static("same-origin"));
    response
}

/// Whether the request comes from a page that this backend serves.
///
/// Browsers leave out `Origin` on some reads, but always send it on writes.
pub fn is_same_page(headers: &HeaderMap, writing: bool) -> bool {
    let Some(expected) = local_origin(headers) else { return false };
    if text(headers, "sec-fetch-site").is_some_and(|site| site != "same-origin") {
        return false;
    }
    text(headers, "origin").map_or(!writing, |origin| origin == expected)
}

/// A header as text.
pub fn text<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers.get(name).and_then(|value| value.to_str().ok())
}

// Next.js forwards the browser's own host. Accepting only loopback names also
// stops DNS rebinding.
fn local_origin(headers: &HeaderMap) -> Option<String> {
    let host = text(headers, "x-forwarded-host").or_else(|| text(headers, "host"))?;
    let name = match host.rsplit_once(':') {
        Some((name, port)) if !port.is_empty() && port.bytes().all(|byte| byte.is_ascii_digit()) => name,
        _ => host,
    };
    LOCAL_NAMES.contains(&name).then(|| format!("http://{host}"))
}

// Other sites cannot add this header without a preflight, which is never answered.
fn is_editor(headers: &HeaderMap) -> bool {
    text(headers, "x-humanoit") == Some("projects")
}

// An <img> cannot send custom headers.
fn is_thumbnail(request: &Request) -> bool {
    let headers = request.headers();
    request.method() == Method::GET
        && request.uri().path() == "/"
        && request.uri().query().is_some_and(|query| query.split('&').any(|pair| pair == "thumbnail=1"))
        && text(headers, "sec-fetch-site") == Some("same-origin")
        && text(headers, "sec-fetch-dest") == Some("image")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn headers(pairs: &[(&'static str, &str)]) -> HeaderMap {
        pairs.iter().map(|(name, value)| (name.parse().unwrap(), value.parse().unwrap())).collect()
    }

    #[test]
    fn every_loopback_name_is_local() {
        for host in ["localhost", "localhost:3000", "127.0.0.1:3001", "[::1]:3000"] {
            assert!(is_same_page(&headers(&[("host", host)]), false), "{host}");
        }
    }

    #[test]
    fn names_that_only_look_local_are_refused() {
        for host in ["evil.test", "localhost.evil.test", "127.0.0.1.evil.test:3000", "localhost:3000:x", ""] {
            assert!(!is_same_page(&headers(&[("host", host)]), false), "{host}");
        }
    }

    #[test]
    fn the_forwarded_host_decides() {
        let forwarded = |host| headers(&[("host", "127.0.0.1:5850"), ("x-forwarded-host", host)]);
        assert!(is_same_page(&forwarded("localhost:3000"), false));
        assert!(!is_same_page(&forwarded("evil.test"), false));
    }

    #[test]
    fn a_write_must_name_its_origin() {
        assert!(!is_same_page(&headers(&[("host", "localhost:3000")]), true));
        let named = headers(&[("host", "localhost:3000"), ("origin", "http://localhost:3000")]);
        assert!(is_same_page(&named, true));
    }

    #[test]
    fn another_port_is_another_page() {
        let other = headers(&[("host", "localhost:3000"), ("origin", "http://localhost:8080")]);
        assert!(!is_same_page(&other, false));
    }
}
