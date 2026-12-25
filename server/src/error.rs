//! Everything that can go wrong in a request, with the text people see.

use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use rusqlite::ErrorCode;
use serde_json::json;

/// The result of anything that can fail during a request.
pub type Result<T, E = Error> = std::result::Result<T, E>;

/// A refused or failed request. The messages are shown in the editor.
#[derive(Debug, thiserror::Error)]
#[allow(missing_docs, reason = "each message says what the variant means")]
pub enum Error {
    #[error("Use the local Humanoit editor.")]
    NotLocal,
    #[error("Unknown project request.")]
    UnknownRequest,
    #[error("This request is not supported.")]
    MethodNotAllowed,

    #[error("Choose a valid project filename.")]
    InvalidProjectName,
    #[error("Choose an OBJ or GLB filename.")]
    InvalidMeshName,
    #[error("Save as a .humanoit project.")]
    NotSavable,
    #[error("The project bundle is incomplete or invalid. Nothing was saved.")]
    InvalidProject,
    #[error("Incomplete GLB export.")]
    InvalidGlb,
    #[error("Choose a deleted project.")]
    InvalidDeletedId,
    #[error("Project exceeds the 256 MB limit.")]
    ProjectTooLarge,
    #[error("Project not found.")]
    ProjectNotFound,
    #[error("No preview available.")]
    NoPreview,
    #[error("That name is already in use. Choose a different name.")]
    NameTaken,
    #[error("The project changed in another tab. Reopen it or save a copy with a different name.")]
    ProjectChanged,
    #[error("GLB exports require a new filename.")]
    GlbNeedsNewName,
    #[error("Mesh not found in the Projects folder.")]
    MeshNotFound,
    #[error("Choose a mesh under 256 MB.")]
    MeshTooLarge,
    #[error("The mesh changed while it was read. Try again.")]
    MeshChanged,
    #[error("Could not save to the Humanoit Projects folder. Check its permissions.")]
    FolderNotWritable(#[source] std::io::Error),
    #[error("This project is damaged in the database. Restore it from a backup.")]
    ProjectDamaged,

    #[error("The project database is unavailable. See the terminal for details.")]
    DatabaseUnavailable,
    #[error("The project database is busy. Try again.")]
    DatabaseBusy,
    #[error("Not enough disk space to save this project.")]
    DiskFull,
    #[error("Could not access the project database.")]
    Database(#[source] rusqlite::Error),

    #[error("The Hairstyles folder is read-only.")]
    HairstylesReadOnly,
    #[error("Use a local Hairstyles folder.")]
    HairstylesNotLocal,
    #[error("Hairstyles folder not found.")]
    HairstylesNotFound,
    #[error("Choose a valid .hair filename.")]
    InvalidHairstyleName,
    #[error("Hairstyle not found.")]
    HairstyleNotFound,
    #[error("Hairstyle thumbnail not found.")]
    HairstylePreviewNotFound,
    #[error("This hairstyle changed. Reopen the hair library to load the latest copy.")]
    HairstyleChanged,
    #[error("Hairstyle file too large.")]
    HairstyleTooLarge,
    #[error("Invalid .hair archive.")]
    InvalidHairstyle,
    #[error("Invalid hairstyle thumbnail.")]
    InvalidHairstylePreview,

    #[error("Could not read the Humanoit Projects folder.")]
    Io(#[from] std::io::Error),
    #[error("The request stopped unexpectedly.")]
    Interrupted(#[from] tokio::task::JoinError),
}

impl From<rusqlite::Error> for Error {
    fn from(error: rusqlite::Error) -> Self {
        match error.sqlite_error_code() {
            Some(ErrorCode::DiskFull) => Self::DiskFull,
            Some(ErrorCode::DatabaseBusy) => Self::DatabaseBusy,
            // The unique index on live names is the only constraint a request can break.
            Some(ErrorCode::ConstraintViolation) => Self::NameTaken,
            _ => Self::Database(error),
        }
    }
}

impl Error {
    /// The HTTP status for this error.
    pub fn status(&self) -> StatusCode {
        match self {
            Self::InvalidProjectName
            | Self::InvalidMeshName
            | Self::NotSavable
            | Self::InvalidProject
            | Self::InvalidGlb
            | Self::InvalidDeletedId
            | Self::InvalidHairstyleName
            | Self::InvalidHairstyle
            | Self::InvalidHairstylePreview => StatusCode::BAD_REQUEST,
            Self::NotLocal | Self::HairstylesNotLocal => StatusCode::FORBIDDEN,
            Self::UnknownRequest
            | Self::ProjectNotFound
            | Self::MeshNotFound
            | Self::NoPreview
            | Self::HairstylesNotFound
            | Self::HairstyleNotFound
            | Self::HairstylePreviewNotFound => StatusCode::NOT_FOUND,
            Self::MethodNotAllowed | Self::HairstylesReadOnly => StatusCode::METHOD_NOT_ALLOWED,
            Self::NameTaken
            | Self::ProjectChanged
            | Self::GlbNeedsNewName
            | Self::MeshChanged
            | Self::HairstyleChanged => StatusCode::CONFLICT,
            Self::ProjectTooLarge | Self::MeshTooLarge | Self::HairstyleTooLarge => StatusCode::PAYLOAD_TOO_LARGE,
            Self::DatabaseUnavailable | Self::DatabaseBusy => StatusCode::SERVICE_UNAVAILABLE,
            Self::DiskFull => StatusCode::INSUFFICIENT_STORAGE,
            Self::ProjectDamaged
            | Self::Database(_)
            | Self::Io(_)
            | Self::FolderNotWritable(_)
            | Self::Interrupted(_) => StatusCode::INTERNAL_SERVER_ERROR,
        }
    }
}

impl IntoResponse for Error {
    fn into_response(self) -> Response {
        // Causes can hold local paths. They belong in the terminal, not the page.
        if let Some(cause) = std::error::Error::source(&self) {
            eprintln!("{self} {cause}");
        }
        (self.status(), Json(json!({"error": self.to_string()}))).into_response()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_full_disk_is_reported_as_such() {
        let full = rusqlite::Error::SqliteFailure(rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_FULL), None);
        assert_eq!(Error::from(full).status(), StatusCode::INSUFFICIENT_STORAGE);
    }

    #[test]
    fn a_locked_database_can_be_tried_again() {
        let busy = rusqlite::Error::SqliteFailure(rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_BUSY), None);
        assert_eq!(Error::from(busy).status(), StatusCode::SERVICE_UNAVAILABLE);
    }

    #[test]
    fn local_paths_stay_out_of_the_message() {
        let error = Error::from(std::io::Error::other("/home/someone/secret"));
        assert!(!error.to_string().contains("someone"));
    }
}
