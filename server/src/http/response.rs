//! Small helpers for responses with a body that is not JSON.

use axum::{
    http::header,
    response::{IntoResponse, Response},
};

/// Any file without a more specific type.
pub const BINARY: &str = "application/octet-stream";
/// Files whose name changes with their content.
pub const FOREVER: &str = "public, max-age=31536000, immutable";

/// Bytes with a content type.
pub fn bytes(content_type: &'static str, data: Vec<u8>) -> Response {
    ([(header::CONTENT_TYPE, content_type)], data).into_response()
}
