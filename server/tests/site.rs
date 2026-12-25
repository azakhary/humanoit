//! The editor build, character files and library. Covers the file serving in
//! `tests/platform/web.test.mjs`, `tests/platform/content.test.mjs` and
//! `tests/companion/railway.test.mjs`.

mod common;

use axum::body::Body;
use common::Backend;

mod pages {
    use super::*;

    #[tokio::test]
    async fn both_pages_are_served() {
        let backend = Backend::new();
        assert_eq!(backend.get("/").await.body, b"home");
        assert_eq!(backend.get("/editor?preset=anime").await.body, b"editor");
    }

    #[tokio::test]
    async fn pages_carry_the_security_headers() {
        let reply = Backend::new().get("/").await;
        assert!(reply.header("content-security-policy").contains("frame-ancestors 'none'"));
        assert_eq!(reply.header("x-content-type-options"), "nosniff");
        assert_eq!(reply.header("referrer-policy"), "no-referrer");
        assert_eq!(reply.header("cache-control"), "no-cache");
    }

    #[tokio::test]
    async fn assets_have_a_type_and_are_cached_for_good() {
        let reply = Backend::new().get("/assets/a.js").await;
        assert_eq!(reply.header("content-type"), "text/javascript");
        assert!(reply.header("cache-control").contains("immutable"));
    }

    #[tokio::test]
    async fn a_head_request_has_the_length_but_no_body() {
        let reply = Backend::new().send("HEAD", "/assets/a.js", &[], Body::empty()).await;
        assert_eq!((reply.status, reply.header("content-length"), reply.body.len()), (200, "4", 0));
    }

    #[tokio::test]
    async fn pages_cannot_be_written() {
        let reply = Backend::new().send("POST", "/", &[], Body::empty()).await;
        assert_eq!((reply.status, reply.header("allow")), (405, "GET, HEAD"));
    }

    #[tokio::test]
    async fn nothing_outside_the_build_is_served() {
        let backend = Backend::new();
        for path in [
            "/../secret.txt",
            "/%2e%2e/secret.txt",
            "/assets/..%2f..%2fsecret.txt",
            "/assets/..%5c..%5csecret.txt",
            "/.env",
            "/.git/config",
            "/assets",
            "/assets/",
            "/nope",
            "//secret.txt",
            "/%zz",
            "/deploy/web.mjs",
        ] {
            assert_eq!(backend.get(path).await.status, 404, "{path}");
        }
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_link_out_of_the_build_is_not_followed() {
        assert_eq!(Backend::new().get("/link.txt").await.status, 404);
    }

    #[tokio::test]
    async fn donations_are_turned_off() {
        let reply = Backend::new().get("/coffee/config").await;
        assert_eq!((reply.status, reply.json()["enabled"].as_bool()), (200, Some(false)));
    }
}

mod character_files {
    use super::*;

    #[tokio::test]
    async fn catalogued_files_are_served_with_their_type() {
        let backend = Backend::new();
        assert_eq!(backend.get("/character/model.json").await.body, b"body");
        assert_eq!(backend.get("/character/manifest.json").await.header("content-type"), "application/json");
    }

    #[tokio::test]
    async fn they_are_never_cached_or_shared() {
        let reply = Backend::new().get("/character/model.json").await;
        assert_eq!(reply.header("cache-control"), "private, no-store");
        assert_eq!(reply.header("cross-origin-resource-policy"), "same-origin");
    }

    #[tokio::test]
    async fn files_outside_the_catalog_are_not_found() {
        let backend = Backend::new();
        for path in ["/character/unknown", "/character/body.student", "/character/"] {
            assert_eq!(backend.get(path).await.status, 404, "{path}");
        }
    }

    #[tokio::test]
    async fn a_damaged_file_is_never_sent() {
        let reply = Backend::new().get("/character/damaged").await;
        assert_eq!((reply.status, reply.body.len()), (502, 0));
    }

    #[tokio::test]
    async fn other_sites_cannot_read_them() {
        let backend = Backend::new();
        for headers in [
            [("host", "evil.test:3000")].as_slice(),
            &[("host", "127.0.0.1:5850"), ("x-forwarded-host", "evil.test")],
            &[("origin", "http://evil.test")],
            &[("sec-fetch-site", "cross-site")],
        ] {
            let reply = backend.send("GET", "/character/model.json", headers, Body::empty()).await;
            assert_eq!(reply.status, 403, "{headers:?}");
        }
    }
}

mod library {
    use super::*;

    #[tokio::test]
    async fn listed_objects_are_served_and_cached() {
        let backend = Backend::new();
        let reply = backend.get("/library/hair").await;
        assert_eq!(reply.body, b"hair");
        assert!(reply.header("cache-control").contains("immutable"));
        let head = backend.send("HEAD", "/library/hair", &[], Body::empty()).await;
        assert_eq!((head.status, head.header("content-length")), (200, "4"));
    }

    #[tokio::test]
    async fn unlisted_objects_are_not_found() {
        let backend = Backend::new();
        for path in ["/library/no", "/library/../private", "/library/"] {
            assert_eq!(backend.get(path).await.status, 404, "{path}");
        }
    }

    #[tokio::test]
    async fn a_truncated_object_is_not_sent_or_cached() {
        let reply = Backend::new().get("/library/short").await;
        assert_eq!((reply.status, reply.header("cache-control")), (502, "no-store"));
    }
}
