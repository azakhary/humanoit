//! The personal hairstyle folder. Covers the local tests in
//! `tests/platform/hairstyles.test.mjs`.
#![allow(clippy::unwrap_used, reason = "a test should stop at the first surprise")]

mod common;

use std::fs::{self, File};

use axum::body::Body;
use common::{API, Backend, EDITOR, JPEG, Reply, zip};
use serde_json::{Value, json};

const NAME: &str = "Test 01 · Երևան & #1";

fn style() -> Vec<u8> {
    zip(&[("style.json", b"{}")])
}

struct Library(Backend);

impl Library {
    /// With one style and its thumbnail.
    fn new() -> Self {
        let library = Self::empty();
        library.write(&format!("{NAME}.HAIR"), &style());
        library.write(&format!("{NAME}.jpg"), JPEG);
        library
    }
    fn empty() -> Self {
        let backend = Backend::new();
        fs::create_dir_all(backend.projects().join("Hairstyles")).unwrap();
        Self(backend)
    }
    fn write(&self, file: &str, bytes: &[u8]) {
        fs::write(self.path(file), bytes).unwrap();
    }
    fn path(&self, file: &str) -> std::path::PathBuf {
        self.0.projects().join("Hairstyles").join(file)
    }
    async fn list(&self) -> Vec<Value> {
        list(&self.0).await.json()["hairstyles"].as_array().unwrap().clone()
    }
    async fn row(&self) -> Value {
        self.list().await.into_iter().find(|row| row["name"] == NAME).unwrap()
    }
    async fn read(&self, row: &Value, extra: &str) -> Reply {
        let mut headers = EDITOR.to_vec();
        headers.push(("x-project-version", row["version"].as_str().unwrap()));
        self.0.send("GET", &format!("{}{extra}", url(row["file"].as_str().unwrap())), &headers, Body::empty()).await
    }
}
async fn list(backend: &Backend) -> Reply {
    backend.send("GET", &format!("{API}/hairstyles"), &EDITOR, Body::empty()).await
}
fn url(file: &str) -> String {
    common::url(file).replace(API, &format!("{API}/hairstyles"))
}

#[tokio::test]
async fn a_missing_folder_is_empty_and_is_not_created() {
    let backend = Backend::new();
    assert_eq!(list(&backend).await.json(), json!({"hairstyles": []}));
    assert!(!backend.projects().exists());
    fs::create_dir(backend.projects()).unwrap();
    assert_eq!(list(&backend).await.json(), json!({"hairstyles": []}));
    assert_eq!(fs::read_dir(backend.projects()).unwrap().count(), 0);
}

#[tokio::test]
async fn only_usable_styles_are_listed() {
    let library = Library::new();
    library.write("Empty.hair", b"");
    library.write(".hidden.hair", &style());
    library.write("stray.jpg", JPEG);
    fs::create_dir(library.path("folder.hair")).unwrap();
    let rows = library.list().await;
    let row = &rows[0];
    let expected = json!({"file": format!("{NAME}.HAIR"), "name": NAME, "size": style().len(), "hasThumbnail": true,
        "updated": row["updated"], "version": row["version"]});
    assert_eq!(rows, [expected]);
    assert!(row["updated"].as_u64().unwrap() > 0);
}

#[tokio::test]
async fn a_listed_style_and_its_thumbnail_can_be_read() {
    let library = Library::new();
    let row = library.row().await;
    assert_eq!(library.read(&row, "").await.body, style());
    assert_eq!(library.read(&row, "&thumbnail=1").await.body, JPEG);
}

#[tokio::test]
async fn a_style_that_changed_must_be_listed_again() {
    let library = Library::new();
    let row = library.row().await;
    library.write(&format!("{NAME}.HAIR"), &style()[..12]);
    assert_eq!(library.read(&row, "").await.status, 409);
    assert_eq!(library.read(&row, "&thumbnail=1").await.status, 409);
}

#[tokio::test]
async fn a_style_is_only_read_by_version() {
    let library = Library::new();
    let reply = library.0.send("GET", &url(&format!("{NAME}.HAIR")), &EDITOR, Body::empty()).await;
    assert_eq!(reply.status, 409);
}

#[tokio::test]
async fn a_deleted_style_is_not_found() {
    let library = Library::new();
    let row = library.row().await;
    fs::remove_file(library.path(&format!("{NAME}.HAIR"))).unwrap();
    assert_eq!(library.read(&row, "").await.status, 404);
}

#[tokio::test]
async fn the_folder_is_read_only() {
    let library = Library::empty();
    for method in ["POST", "PUT", "PATCH", "DELETE"] {
        let reply = library.0.send(method, &format!("{API}/hairstyles"), &EDITOR, Body::empty()).await;
        assert_eq!(reply.status, 405, "{method}");
    }
    assert_eq!(fs::read_dir(library.path("")).unwrap().count(), 0);
}

#[tokio::test]
async fn other_pages_cannot_read_the_folder() {
    let library = Library::new();
    let path = format!("{API}/hairstyles");
    for headers in [
        [].as_slice(),
        &[EDITOR[0], ("origin", "https://example.com")],
        &[("sec-fetch-site", "same-origin"), ("sec-fetch-dest", "image")],
    ] {
        let reply = library.0.send("GET", &format!("{path}?thumbnail=1"), headers, Body::empty()).await;
        assert_eq!(reply.status, 403);
    }
}

#[tokio::test]
async fn names_that_are_not_plain_hair_files_are_refused() {
    let library = Library::empty();
    let long = format!("{}.hair", "x".repeat(251));
    for file in ["../out.hair", "A\\b.hair", "A/b.hair", "CON.hair", ".private.hair", "stray.jpg", "a.hair\0", &long] {
        let reply = library.0.send("GET", &url(file), &EDITOR, Body::empty()).await;
        assert_eq!(reply.status, 400, "{file:?}");
    }
}

#[tokio::test]
async fn a_damaged_style_does_not_hide_a_working_one() {
    let library = Library::new();
    library.write("Bad.hair", b"bad data");
    let rows = library.list().await;
    let bad = rows.iter().find(|row| row["name"] == "Bad").unwrap();
    assert_eq!((rows.len(), library.read(bad, "").await.status), (2, 400));
    assert_eq!(library.read(&library.row().await, "").await.body, style());
}

#[tokio::test]
async fn styles_and_thumbnails_over_the_limit_are_not_offered() {
    let library = Library::new();
    // A sparse file: it has the size but takes no space.
    File::create(library.path("Huge.hair")).unwrap().set_len(130_000_001).unwrap();
    library.write(&format!("{NAME}.jpg"), &vec![0; 512_001]);
    let rows = library.list().await;
    assert_eq!((rows.len(), &rows[0]["hasThumbnail"]), (1, &json!(false)));
    assert_eq!(library.read(&rows[0], "&thumbnail=1").await.status, 413);
}

#[tokio::test]
async fn a_thumbnail_that_is_not_a_jpeg_is_refused() {
    let library = Library::new();
    library.write(&format!("{NAME}.jpg"), b"invalid");
    let row = library.row().await;
    assert_eq!(library.read(&row, "&thumbnail=1").await.status, 400);
    assert_eq!(library.read(&row, "").await.body, style());
}

#[cfg(unix)]
mod links {
    use std::os::unix::fs::symlink;

    use super::*;

    #[tokio::test]
    async fn a_linked_projects_folder_is_refused() {
        let backend = Backend::new();
        symlink(backend.root.path(), backend.projects()).unwrap();
        assert_eq!(list(&backend).await.status, 403);
    }

    #[tokio::test]
    async fn a_linked_hairstyles_folder_is_refused() {
        let backend = Backend::new();
        fs::create_dir(backend.projects()).unwrap();
        symlink(backend.root.path(), backend.projects().join("Hairstyles")).unwrap();
        assert_eq!(list(&backend).await.status, 403);
    }

    #[tokio::test]
    async fn linked_styles_and_thumbnails_are_ignored() {
        let library = Library::new();
        let outside = library.0.root.path().join("outside");
        fs::write(&outside, JPEG).unwrap();
        fs::remove_file(library.path(&format!("{NAME}.jpg"))).unwrap();
        symlink(&outside, library.path(&format!("{NAME}.jpg"))).unwrap();
        symlink(&outside, library.path("Link.hair")).unwrap();
        let rows = library.list().await;
        assert_eq!((rows.len(), &rows[0]["hasThumbnail"]), (1, &json!(false)));
        assert_eq!(library.read(&rows[0], "&thumbnail=1").await.status, 404);
    }

    #[tokio::test]
    async fn a_style_replaced_by_a_link_is_not_found() {
        let library = Library::new();
        let row = library.row().await;
        let (path, outside) = (library.path(&format!("{NAME}.HAIR")), library.0.root.path().join("outside"));
        fs::rename(&path, &outside).unwrap();
        symlink(&outside, &path).unwrap();
        assert_eq!(library.read(&row, "").await.status, 404);
    }
}
