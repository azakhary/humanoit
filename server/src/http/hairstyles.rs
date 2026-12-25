//! The personal hairstyle folder over HTTP.

use std::sync::Arc;

use axum::{
    Json,
    extract::{Query, State},
    http::HeaderMap,
    response::{IntoResponse, Response},
};
use serde_json::json;

use super::{
    guard::text,
    projects::Params,
    response::{BINARY, bytes},
};
use crate::{Error, Result, state::AppState};

pub async fn read(
    State(state): State<Arc<AppState>>,
    Query(params): Query<Params>,
    headers: HeaderMap,
) -> Result<Response> {
    let (styles, preview) = (state.hairstyles.clone(), params.wants_thumbnail());
    let expected = text(&headers, "x-project-version").map(str::to_owned);
    tokio::task::spawn_blocking(move || match params.file {
        None if preview => Err(Error::InvalidHairstyleName),
        None => Ok(Json(json!({"hairstyles": styles.list()?})).into_response()),
        Some(file) if preview => Ok(bytes("image/jpeg", styles.preview(&file, expected.as_deref())?)),
        Some(file) => Ok(bytes(BINARY, styles.read(&file, expected.as_deref())?)),
    })
    .await?
}
