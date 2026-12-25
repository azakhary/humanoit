//! A complete backend in a temporary folder, and a small client for it.
#![allow(dead_code, reason = "each test file uses its own part of this module")]
#![allow(clippy::unwrap_used, reason = "a test should stop at the first surprise")]

use std::{
    fs,
    io::{Cursor, Write},
    path::{Path, PathBuf},
    sync::Arc,
};

use axum::{
    Router,
    body::{Body, to_bytes},
    http::{HeaderMap, Request},
};
use humanoit_server::{config::Config, digest::sha256, http, state::AppState};
use serde_json::{Value, json};
use tempfile::TempDir;
use tower::ServiceExt;
use zip::{ZipWriter, write::SimpleFileOptions};

pub const API: &str = "/api/humanoit/projects";
pub const JPEG: &[u8] = &[0xff, 0xd8, 0xff, 0xd9];
pub const GLB: &[u8] = b"glTF\x02\0\0\0\x18\0\0\0\x04\0\0\0JSON{}  ";

/// What the editor sends with every project request.
pub const EDITOR: [(&str, &str); 3] =
    [("x-humanoit", "projects"), ("origin", "http://localhost:3000"), ("content-type", "application/octet-stream")];

pub struct Backend {
    pub root: TempDir,
    app: Router,
}

pub struct Reply {
    pub status: u16,
    pub headers: HeaderMap,
    pub body: Vec<u8>,
}

impl Reply {
    pub fn json(&self) -> Value {
        serde_json::from_slice(&self.body).unwrap()
    }
    pub fn header(&self, name: &str) -> &str {
        self.headers.get(name).map_or("", |value| value.to_str().unwrap())
    }
}

impl Backend {
    pub fn new() -> Self {
        let root = tempfile::tempdir().unwrap();
        let config = config(root.path());
        Self { app: http::router(Arc::new(AppState::open(&config).unwrap())), root }
    }

    pub fn projects(&self) -> PathBuf {
        self.root.path().join("Projects")
    }

    pub async fn send(&self, method: &str, path: &str, headers: &[(&str, &str)], body: impl Into<Body>) -> Reply {
        let mut request = Request::builder().method(method).uri(path);
        if !headers.iter().any(|(name, _)| *name == "host") {
            request = request.header("host", "localhost:3000");
        }
        for (name, value) in headers {
            request = request.header(*name, *value);
        }
        let response = self.app.clone().oneshot(request.body(body.into()).unwrap()).await.unwrap();
        let (parts, body) = response.into_parts();
        Reply {
            status: parts.status.as_u16(),
            headers: parts.headers,
            body: to_bytes(body, usize::MAX).await.unwrap().to_vec(),
        }
    }

    /// A page load, without the editor's headers.
    pub async fn get(&self, path: &str) -> Reply {
        self.send("GET", path, &[], Body::empty()).await
    }

    pub async fn list(&self) -> Vec<Value> {
        self.send("GET", API, &EDITOR, Body::empty()).await.json()["projects"].as_array().unwrap().clone()
    }

    pub async fn read(&self, file: &str, extra: &str) -> Reply {
        self.send("GET", &format!("{}{extra}", url(file)), &EDITOR, Body::empty()).await
    }

    pub async fn save(&self, file: &str, bytes: &[u8], version: Option<&str>) -> Reply {
        let mut headers = EDITOR.to_vec();
        headers.extend(version.map(|version| ("x-project-version", version)));
        self.send("POST", &url(file), &headers, bytes.to_vec()).await
    }
}

/// Folders, two catalogued files, one damaged file and a link out of the site.
pub fn config(root: &Path) -> Config {
    let root = root.canonicalize().unwrap();
    for folder in ["site/assets", "data/objects", "library"] {
        fs::create_dir_all(root.join(folder)).unwrap();
    }
    fs::write(root.join("site/index.html"), "home").unwrap();
    fs::write(root.join("site/editor.html"), "editor").unwrap();
    fs::write(root.join("site/assets/a.js"), "code").unwrap();
    fs::write(root.join("secret.txt"), "secret").unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(root.join("secret.txt"), root.join("site/link.txt")).unwrap();
    let pin = |folder: &str, data: &[u8], on_disk: &[u8]| {
        let hash = sha256(data);
        fs::write(root.join(folder).join(&hash), on_disk).unwrap();
        json!({"sha256": hash, "bytes": data.len()})
    };
    let catalog = json!({
        "routes": {
            "/character/manifest.json": pin("data/objects", b"{}", b"{}"),
            "/character/model.json": pin("data/objects", b"body", b"body"),
            "/character/damaged": pin("data/objects", b"good", b"evil"),
        },
        "library": {
            "library/hair": pin("library", b"hair", b"hair"),
            "library/short": pin("library", b"complete", b"comp"),
        },
    });
    fs::write(root.join("data/routes.json"), catalog.to_string()).unwrap();
    Config {
        port: 0,
        site: root.join("site"),
        data: root.join("data"),
        library: root.join("library"),
        projects: root.join("Projects"),
        database: root.join("database/humanoit.sqlite"),
    }
}

pub fn url(file: &str) -> String {
    let encoded: String = file.bytes().map(|byte| format!("%{byte:02X}")).collect();
    format!("{API}?file={encoded}")
}

pub fn zip(files: &[(&str, &[u8])]) -> Vec<u8> {
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    for (name, data) in files {
        zip.start_file(*name, SimpleFileOptions::default()).unwrap();
        zip.write_all(data).unwrap();
    }
    zip.finish().unwrap().into_inner()
}

/// A project with an attachment and a thumbnail.
pub fn bundle(name: &str) -> Vec<u8> {
    bundle_with(name, b"portrait")
}

/// The attachment no longer matches its hash.
pub fn damaged_bundle(name: &str) -> Vec<u8> {
    bundle_with(name, b"broken")
}

fn bundle_with(name: &str, asset: &[u8]) -> Vec<u8> {
    let id = sha256(b"portrait");
    let document = json!({"name": name, "preset": "asian", "attachments": {"referenceFront": {"id": id}}});
    zip(&[("project.json", document.to_string().as_bytes()), (&format!("assets/{id}"), asset), ("thumbnail.jpg", JPEG)])
}
