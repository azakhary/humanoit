//! The local Humanoit backend.
//!
//! It runs on one computer, behind the Next.js pages, and does two jobs: it
//! serves the editor and the verified character files, and it keeps projects
//! in a SQLite database.
//!
//! - [`config`] reads the command line.
//! - [`http`] turns requests into calls to the modules below.
//! - [`store`] is the project database.
//! - [`hairstyles`] reads the personal hairstyle folder.
//! - [`meshes`] reads and writes meshes in the Projects folder.
//! - [`catalog`] serves files that must match a known hash.
//! - [`project`] and [`names`] check what people try to save.

pub mod catalog;
pub mod config;
pub mod digest;
pub mod disk;
pub mod error;
pub mod hairstyles;
pub mod http;
pub mod meshes;
pub mod names;
pub mod project;
pub mod state;
pub mod store;

pub use error::{Error, Result};
