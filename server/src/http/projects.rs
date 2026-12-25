//! The project API. Companion's projects folder answers the same requests,
//! so the editor uses one client for both.

use std::sync::Arc;

use axum::{
    Json,
    body::Bytes,
    extract::{Query, State, rejection::BytesRejection},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use serde::Deserialize;
use serde_json::{Value, json};

use super::{
    guard::text,
    response::{BINARY, bytes},
};
use crate::{
    Error, Result, names,
    state::AppState,
    store::{Document, Metadata},
};

/// Everything a request can put in its URL.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct Params {
    pub file: Option<String>,
    to: Option<String>,
    id: Option<String>,
    thumbnail: Option<String>,
    mesh: Option<String>,
}

impl Params {
    /// Whether the picture is wanted instead of the file.
    pub fn wants_thumbnail(&self) -> bool {
        self.thumbnail.as_deref() == Some("1")
    }

    fn wants_mesh(&self) -> bool {
        self.mesh.as_deref() == Some("1")
    }

    fn project(self) -> Result<String> {
        self.file.filter(|file| names::is_project(file)).ok_or(Error::InvalidProjectName)
    }

    fn mesh(self) -> Result<String> {
        self.file.filter(|file| names::is_mesh(file)).ok_or(Error::InvalidMeshName)
    }
}

pub async fn info(State(state): State<Arc<AppState>>) -> Result<Json<Value>> {
    state.with_store(|store| Ok(Json(json!({"id": store.id(), "storage": "sqlite"})))).await
}

pub async fn read(State(state): State<Arc<AppState>>, Query(params): Query<Params>) -> Result<Response> {
    if params.wants_thumbnail() {
        let file = params.project()?;
        return Ok(bytes("image/jpeg", state.with_store(move |store| store.thumbnail(&file)).await?));
    }
    let file = match params {
        Params { file: None, .. } if !params.wants_mesh() => {
            let projects = state.with_store(|store| store.list()).await?;
            return Ok(Json(json!({"projects": projects})).into_response());
        }
        _ if params.wants_mesh() => {
            let (meshes, file) = (state.meshes.clone(), params.mesh()?);
            return Ok(document(tokio::task::spawn_blocking(move || meshes.read(&file)).await??));
        }
        _ => params.project()?,
    };
    state.with_store(move |store| store.read(&file)).await.map(document)
}

fn document(found: Document) -> Response {
    let headers = [("x-project-version", found.version), ("x-project-updated", found.updated.to_string())];
    (headers, bytes(BINARY, found.bytes)).into_response()
}

pub async fn save(
    State(state): State<Arc<AppState>>,
    Query(params): Query<Params>,
    headers: HeaderMap,
    body: Result<Bytes, BytesRejection>,
) -> Result<Json<Metadata>> {
    let file = params.file.filter(|file| is_savable(file)).ok_or(Error::NotSavable)?;
    if text(&headers, "content-type") != Some(BINARY) {
        return Err(Error::NotSavable);
    }
    let body = body.map_err(|rejection| match rejection.status() {
        StatusCode::PAYLOAD_TOO_LARGE => Error::ProjectTooLarge,
        _ => Error::InvalidProject,
    })?;
    let expected = text(&headers, "x-project-version").map(str::to_owned);
    if names::is_mesh(&file) {
        if expected.is_some() {
            return Err(Error::GlbNeedsNewName);
        }
        let meshes = state.meshes.clone();
        return tokio::task::spawn_blocking(move || meshes.save(&file, &body)).await?.map(Json);
    }
    state.with_store(move |store| store.save(&file, expected.as_deref(), &body)).await.map(Json)
}

pub async fn rename(State(state): State<Arc<AppState>>, Query(mut params): Query<Params>) -> Result<Json<Metadata>> {
    let to = params.to.take().filter(|to| names::is_project(to) && to.ends_with(".humanoit"));
    let to = to.ok_or(Error::NotSavable)?;
    let file = params.project()?;
    state.with_store(move |store| store.rename(&file, &to)).await.map(Json)
}

pub async fn delete(State(state): State<Arc<AppState>>, Query(params): Query<Params>) -> Result<Json<Value>> {
    let file = params.project()?;
    let id = state.with_store(move |store| store.delete(&file)).await?;
    Ok(Json(json!({"id": id})))
}

pub async fn restore(State(state): State<Arc<AppState>>, Query(params): Query<Params>) -> Result<Json<Metadata>> {
    let id = params.id.and_then(|id| id.parse().ok()).ok_or(Error::InvalidDeletedId)?;
    state.with_store(move |store| store.restore(id)).await.map(Json)
}

// Older extensions can be opened, but a save always uses the current one.
fn is_savable(file: &str) -> bool {
    names::is_project(file) && file.ends_with(".humanoit") || names::is_mesh(file) && file.ends_with(".glb")
}
