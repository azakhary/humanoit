//! The project API. Covers `tests/app/projects.test.mjs`,
//! `tests/companion/projects.test.mjs` and the client test in
//! `tests/platform/hairstyles.test.mjs`, which check the Node.js version.

mod common;

use std::fs;

use axum::body::Body;
use common::{API, Backend, EDITOR, GLB, JPEG, bundle, damaged_bundle, url};
use humanoit_server::project::SIZE_LIMIT;
use serde_json::{Value, json};

mod reading {
    use super::*;

    #[tokio::test]
    async fn a_project_comes_back_byte_for_byte() {
        let backend = Backend::new();
        let (file, bytes) = ("Arpi 01 · Երևան.humanoit", bundle("Arpi"));
        let saved = backend.save(file, &bytes, None).await.json();
        let reply = backend.read(file, "").await;
        assert_eq!((saved["file"].as_str(), reply.body), (Some(file), bytes));
    }

    #[tokio::test]
    async fn the_list_describes_a_project_like_the_save_did() {
        let backend = Backend::new();
        let saved = backend.save("Arpi.humanoit", &bundle("Arpi"), None).await.json();
        assert_eq!(saved["hasThumbnail"], true);
        assert_eq!(saved["size"], bundle("Arpi").len());
        assert_eq!(backend.list().await, [saved]);
    }

    #[tokio::test]
    async fn headers_carry_the_version_and_time_and_forbid_caching() {
        let backend = Backend::new();
        let saved = backend.save("Arpi.humanoit", &bundle("Arpi"), None).await.json();
        let reply = backend.read("Arpi.humanoit", "").await;
        assert_eq!(reply.header("x-project-version"), saved["version"].as_str().unwrap());
        assert_eq!(reply.header("x-project-updated"), saved["updated"].to_string());
        assert_eq!(reply.header("cache-control"), "no-store");
        assert_eq!(reply.header("cross-origin-resource-policy"), "same-origin");
    }

    #[tokio::test]
    async fn a_thumbnail_can_be_shown_in_an_image() {
        let backend = Backend::new();
        backend.save("Arpi.humanoit", &bundle("Arpi"), None).await;
        let image = [("sec-fetch-site", "same-origin"), ("sec-fetch-dest", "image")];
        let path = format!("{}&thumbnail=1", url("Arpi.humanoit"));
        let reply = backend.send("GET", &path, &image, Body::empty()).await;
        assert_eq!((reply.header("content-type"), reply.body.as_slice()), ("image/jpeg", JPEG));
    }

    #[tokio::test]
    async fn a_project_without_a_thumbnail_has_none() {
        let backend = Backend::new();
        let bytes = common::zip(&[("project.json", br#"{"preset":"a"}"#)]);
        assert_eq!(backend.save("Plain.humanoit", &bytes, None).await.json()["hasThumbnail"], false);
        assert_eq!(backend.read("Plain.humanoit", "&thumbnail=1").await.status, 404);
    }

    #[tokio::test]
    async fn a_missing_project_is_not_found() {
        let backend = Backend::new();
        assert_eq!(backend.read("Missing.humanoit", "").await.status, 404);
        assert_eq!(backend.read("Missing.humanoit", "&thumbnail=1").await.status, 404);
    }
}

mod saving {
    use super::*;

    #[tokio::test]
    async fn repeated_saves_each_need_the_latest_version() {
        let backend = Backend::new();
        let mut version = backend.save("A.humanoit", &bundle("original"), None).await.json()["version"].clone();
        for name in ["first", "second", "third"] {
            let reply = backend.save("A.humanoit", &bundle(name), version.as_str()).await;
            assert_eq!(reply.status, 200);
            version = reply.json()["version"].clone();
        }
        assert_eq!(backend.read("A.humanoit", "").await.body, bundle("third"));
    }

    #[tokio::test]
    async fn saving_the_same_bytes_again_still_makes_a_new_version() {
        let backend = Backend::new();
        let first = backend.save("A.humanoit", &bundle("same"), None).await.json();
        let second = backend.save("A.humanoit", &bundle("same"), first["version"].as_str()).await.json();
        assert_ne!(first["version"], second["version"]);
        assert_eq!(backend.save("A.humanoit", &bundle("same"), first["version"].as_str()).await.status, 409);
    }

    #[tokio::test]
    async fn a_duplicate_name_cannot_replace_a_project() {
        let backend = Backend::new();
        backend.save("Arpi.humanoit", &bundle("first"), None).await;
        assert_eq!(backend.save("Arpi.humanoit", &bundle("duplicate"), None).await.status, 409);
        assert_eq!(backend.read("Arpi.humanoit", "").await.body, bundle("first"));
    }

    #[tokio::test]
    async fn a_broken_bundle_cannot_replace_a_project() {
        let backend = Backend::new();
        let bytes = bundle("first");
        let version = backend.save("Arpi.humanoit", &bytes, None).await.json()["version"].clone();
        for broken in [damaged_bundle("broken"), bytes[..bytes.len() - 20].to_vec(), Vec::new()] {
            assert_eq!(backend.save("Arpi.humanoit", &broken, version.as_str()).await.status, 400);
        }
        assert_eq!(backend.read("Arpi.humanoit", "").await.body, bytes);
    }

    #[tokio::test]
    async fn only_one_of_two_saves_at_the_same_time_wins() {
        let backend = Backend::new();
        let version = backend.save("Arpi.humanoit", &bundle("first"), None).await.json()["version"].clone();
        let (second, third) = (bundle("second"), bundle("third"));
        let (one, two) = tokio::join!(
            backend.save("Arpi.humanoit", &second, version.as_str()),
            backend.save("Arpi.humanoit", &third, version.as_str()),
        );
        let mut statuses = [one.status, two.status];
        statuses.sort_unstable();
        assert_eq!(statuses, [200, 409]);
        let latest = if one.status == 200 { one.json() } else { two.json() };
        assert_eq!(
            backend.read("Arpi.humanoit", "").await.header("x-project-version"),
            latest["version"].as_str().unwrap()
        );
    }

    #[tokio::test]
    async fn a_deleted_project_is_not_brought_back_by_an_open_tab() {
        let backend = Backend::new();
        let version = backend.save("Arpi.humanoit", &bundle("first"), None).await.json()["version"].clone();
        backend.send("DELETE", &url("Arpi.humanoit"), &EDITOR, Body::empty()).await;
        assert_eq!(backend.save("Arpi.humanoit", &bundle("first"), version.as_str()).await.status, 409);
        assert!(backend.list().await.is_empty());
    }

    #[tokio::test]
    async fn older_extensions_cannot_be_used_for_new_files() {
        let backend = Backend::new();
        for file in ["Sample.forma", "Sample.ultrahuman"] {
            assert_eq!(backend.save(file, &bundle("Arpi"), None).await.status, 400, "{file}");
        }
    }

    #[tokio::test]
    async fn the_body_must_be_binary() {
        let backend = Backend::new();
        let headers = [EDITOR[0], EDITOR[1], ("content-type", "text/plain")];
        assert_eq!(backend.send("POST", &url("A.humanoit"), &headers, bundle("A")).await.status, 400);
    }

    #[tokio::test]
    async fn a_project_over_the_limit_is_refused() {
        let backend = Backend::new();
        let reply = backend.save("Huge.humanoit", &vec![0; SIZE_LIMIT + 1], None).await;
        assert_eq!((reply.status, reply.json()["error"].as_str()), (413, Some("Project exceeds the 256 MB limit.")));
    }
}

mod exports {
    use super::*;

    #[tokio::test]
    async fn a_glb_is_saved_but_not_listed_as_a_project() {
        let backend = Backend::new();
        assert_eq!(backend.save("Character.glb", GLB, None).await.json()["file"], "Character.glb");
        assert_eq!(backend.read("Character.glb", "&mesh=1").await.body, GLB);
        assert!(backend.list().await.is_empty());
    }

    #[tokio::test]
    async fn a_glb_is_a_file_that_other_programs_can_open() {
        let backend = Backend::new();
        backend.save("Character.glb", GLB, None).await;
        assert_eq!(fs::read(backend.projects().join("Character.glb")).unwrap(), GLB);
        assert_eq!(fs::read_dir(backend.projects()).unwrap().count(), 1);
    }

    #[tokio::test]
    async fn a_mesh_put_in_the_folder_can_be_read() {
        let backend = Backend::new();
        fs::create_dir(backend.projects()).unwrap();
        fs::write(backend.projects().join("Scan.obj"), "v 0 0 0").unwrap();
        assert_eq!(backend.read("Scan.obj", "&mesh=1").await.body, b"v 0 0 0");
        assert_eq!(backend.save("Scan.glb", GLB, None).await.status, 200);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_link_out_of_the_folder_is_never_followed() {
        let backend = Backend::new();
        let secret = backend.root.path().join("secret.txt");
        fs::create_dir(backend.projects()).unwrap();
        std::os::unix::fs::symlink(&secret, backend.projects().join("Link.glb")).unwrap();
        assert_eq!(backend.read("Link.glb", "&mesh=1").await.status, 404);
        assert_eq!(backend.save("Link.glb", GLB, None).await.status, 409);
        assert_eq!(fs::read(secret).unwrap(), b"secret");
        assert_eq!(fs::read_dir(backend.projects()).unwrap().count(), 1);
    }

    #[tokio::test]
    async fn a_glb_never_replaces_another_file() {
        let backend = Backend::new();
        let version = backend.save("Character.glb", GLB, None).await.json()["version"].clone();
        assert_eq!(backend.save("Character.glb", GLB, version.as_str()).await.status, 409);
        assert_eq!(backend.save("Character.glb", GLB, None).await.status, 409);
    }

    #[tokio::test]
    async fn an_incomplete_glb_is_refused() {
        assert_eq!(Backend::new().save("Character.glb", &GLB[..22], None).await.status, 400);
    }

    #[tokio::test]
    async fn exports_need_a_plain_glb_name() {
        let backend = Backend::new();
        for file in ["../Character.glb", "bad/name.glb", ".private.glb", "Other.obj"] {
            assert_eq!(backend.save(file, GLB, None).await.status, 400, "{file}");
        }
    }

    #[tokio::test]
    async fn mesh_fitting_reads_only_a_named_mesh() {
        let backend = Backend::new();
        backend.save("Target.glb", GLB, None).await;
        assert_eq!(backend.read("Target.glb", "").await.status, 400);
        assert_eq!(backend.read("Target.glb", "&mesh=1&thumbnail=1").await.status, 400);
        assert_eq!(backend.read("Missing.obj", "&mesh=1").await.status, 404);
        for file in ["../Target.OBJ", ".hidden.obj", "Target.humanoit", "https://site/path.glb", "data.json"] {
            assert_eq!(backend.read(file, "&mesh=1").await.status, 400, "{file}");
        }
    }
}

mod changing {
    use super::*;

    #[tokio::test]
    async fn a_renamed_project_keeps_its_content() {
        let backend = Backend::new();
        backend.save("Mara.humanoit", &bundle("Mara"), None).await;
        let path = format!("{}&to=Ilya.humanoit", url("Mara.humanoit"));
        assert_eq!(backend.send("PATCH", &path, &EDITOR, Body::empty()).await.json()["name"], "Ilya");
        assert_eq!(backend.read("Ilya.humanoit", "").await.body, bundle("Mara"));
        assert_eq!(backend.read("Mara.humanoit", "").await.status, 404);
    }

    #[tokio::test]
    async fn a_new_name_must_be_a_free_project_name() {
        let backend = Backend::new();
        backend.save("Mara.humanoit", &bundle("Mara"), None).await;
        backend.save("Ilya.humanoit", &bundle("Ilya"), None).await;
        for (to, status) in [("Ilya.humanoit", 409), ("a.glb", 400), ("..%2Fa.humanoit", 400), ("", 400)] {
            let path = format!("{}&to={to}", url("Mara.humanoit"));
            assert_eq!(backend.send("PATCH", &path, &EDITOR, Body::empty()).await.status, status, "{to}");
        }
    }

    #[tokio::test]
    async fn a_deleted_project_can_be_restored() {
        let backend = Backend::new();
        let saved = backend.save("Mara.humanoit", &bundle("Mara"), None).await.json();
        let deleted = backend.send("DELETE", &url("Mara.humanoit"), &EDITOR, Body::empty()).await.json();
        assert!(backend.list().await.is_empty());
        let path = format!("{API}/restore?id={}", deleted["id"]);
        assert_eq!(backend.send("POST", &path, &EDITOR, Body::empty()).await.json(), saved);
        assert_eq!(backend.list().await, [saved]);
    }

    #[tokio::test]
    async fn restoring_needs_the_id_of_a_deleted_project() {
        let backend = Backend::new();
        for (id, status) in [("1", 404), ("x", 400), ("", 400)] {
            let path = format!("{API}/restore?id={id}");
            assert_eq!(backend.send("POST", &path, &EDITOR, Body::empty()).await.status, status, "{id}");
        }
    }
}

mod access {
    use super::*;

    async fn status(backend: &Backend, method: &str, headers: &[(&str, &str)]) -> u16 {
        backend.send(method, &url("A.humanoit"), headers, bundle("A")).await.status
    }

    #[tokio::test]
    async fn requests_without_the_editor_header_are_refused() {
        let backend = Backend::new();
        assert_eq!(backend.get(API).await.status, 403);
        for method in ["GET", "POST", "PATCH", "DELETE"] {
            assert_eq!(status(&backend, method, &EDITOR[1..]).await, 403, "{method}");
        }
    }

    #[tokio::test]
    async fn other_origins_are_refused() {
        let backend = Backend::new();
        for origin in ["null", "https://example.com", "http://localhost:30001", "https://localhost:3000", ""] {
            let headers = [EDITOR[0], ("origin", origin), EDITOR[2]];
            assert_eq!(status(&backend, "POST", &headers).await, 403, "{origin}");
        }
        assert!(backend.list().await.is_empty());
    }

    #[tokio::test]
    async fn a_write_without_an_origin_is_refused() {
        assert_eq!(status(&Backend::new(), "POST", &[EDITOR[0], EDITOR[2]]).await, 403);
    }

    #[tokio::test]
    async fn a_site_that_points_its_name_at_this_computer_is_refused() {
        let headers = [EDITOR[0], ("origin", "http://evil.test"), ("host", "evil.test"), EDITOR[2]];
        assert_eq!(status(&Backend::new(), "POST", &headers).await, 403);
    }

    #[tokio::test]
    async fn an_image_can_only_ask_for_thumbnails_on_the_same_site() {
        let backend = Backend::new();
        backend.save("A.humanoit", &bundle("A"), None).await;
        let picture = format!("{}&thumbnail=1", url("A.humanoit"));
        let image = [("sec-fetch-site", "same-origin"), ("sec-fetch-dest", "image")];
        let other_site = [("sec-fetch-site", "cross-site"), ("sec-fetch-dest", "image")];
        assert_eq!(backend.send("GET", &picture, &other_site, Body::empty()).await.status, 403);
        assert_eq!(backend.send("GET", &url("A.humanoit"), &image, Body::empty()).await.status, 403);
        assert_eq!(backend.send("DELETE", &picture, &image, Body::empty()).await.status, 403);
    }

    #[tokio::test]
    async fn names_that_are_not_plain_files_are_refused() {
        let backend = Backend::new();
        for file in [
            "../test.humanoit",
            "a/b.humanoit",
            "a\\b.humanoit",
            ".hidden.humanoit",
            "/etc/passwd",
            "Notes.txt",
            "test.humanoit\0",
        ] {
            assert_eq!(backend.read(file, "").await.status, 400, "{file:?}");
            assert_eq!(backend.save(file, &bundle("test"), None).await.status, 400, "{file:?}");
        }
    }

    #[tokio::test]
    async fn unknown_paths_are_not_found() {
        let backend = Backend::new();
        for path in ["/..", "/other", "/hairstyles/x", "x"] {
            let reply = backend.send("GET", &format!("{API}{path}"), &EDITOR, Body::empty()).await;
            assert_eq!(reply.status, 404, "{path}");
        }
    }

    #[tokio::test]
    async fn unsupported_methods_explain_themselves() {
        let reply = Backend::new().send("PUT", API, &EDITOR, Body::empty()).await;
        assert_eq!((reply.status, reply.json()["error"].is_string()), (405, true));
    }

    #[tokio::test]
    async fn errors_do_not_contain_local_paths() {
        let backend = Backend::new();
        let reply = backend.read("Missing.humanoit", "").await;
        assert_eq!(reply.json(), json!({"error": "Project not found."}));
        assert!(!String::from_utf8(reply.body).unwrap().contains(backend.root.path().to_str().unwrap()));
    }
}

mod database {
    use std::{fs, sync::Arc};

    use axum::http::Request;
    use humanoit_server::{http, state::AppState};
    use tower::ServiceExt;

    use super::*;

    #[tokio::test]
    async fn its_id_stays_the_same_and_names_no_folder() {
        let backend = Backend::new();
        let path = format!("{API}/info");
        let info: Value = backend.send("GET", &path, &EDITOR, Body::empty()).await.json();
        assert_eq!(info["storage"], "sqlite");
        assert!(info["id"].as_str().unwrap().starts_with("sqlite-"));
        assert_eq!(info, backend.send("GET", &path, &EDITOR, Body::empty()).await.json());
    }

    #[tokio::test]
    async fn the_editor_still_opens_when_it_cannot_be_used() {
        let root = tempfile::tempdir().unwrap();
        let config = common::config(root.path());
        fs::create_dir_all(&config.database).unwrap();
        let app = http::router(Arc::new(AppState::open(&config).unwrap()));
        let send = |path: &str| {
            let request = Request::get(path).header("host", "localhost:3000").header("x-humanoit", "projects");
            app.clone().oneshot(request.body(Body::empty()).unwrap())
        };
        assert_eq!(send("/editor").await.unwrap().status(), 200);
        assert_eq!(send(API).await.unwrap().status(), 503);
    }
}
