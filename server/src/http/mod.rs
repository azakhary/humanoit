//! Routes and what each one needs.

mod files;
mod guard;
mod hairstyles;
mod projects;
mod response;

use std::sync::Arc;

use axum::{
    Json, Router,
    extract::DefaultBodyLimit,
    middleware,
    routing::{any, get, post},
};
use serde_json::{Value, json};

use crate::{Error, project, state::AppState};

/// Builds the whole application.
pub fn router(state: Arc<AppState>) -> Router {
    Router::new()
        .nest("/api/humanoit/projects", project_routes())
        .route("/coffee/config", get(donations))
        .fallback(files::serve)
        .with_state(state)
}

fn project_routes() -> Router<Arc<AppState>> {
    Router::new()
        .route("/", get(projects::read).post(projects::save).patch(projects::rename).delete(projects::delete))
        .route("/info", get(projects::info))
        .route("/restore", post(projects::restore))
        .route("/hairstyles", get(hairstyles::read).fallback(|| async { Error::HairstylesReadOnly }))
        .route("/{*unknown}", any(|| async { Error::UnknownRequest }))
        .method_not_allowed_fallback(|| async { Error::MethodNotAllowed })
        .layer(DefaultBodyLimit::max(project::SIZE_LIMIT))
        // Outermost, so nothing is read from a request that is not allowed.
        .layer(middleware::from_fn(guard::local_editor))
}

// Donations only work on the hosted site. This tells the editor so.
async fn donations() -> Json<Value> {
    Json(json!({"ok": true, "enabled": false, "currency": "usd", "tiers": []}))
}
