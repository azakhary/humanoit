//! What every request handler shares.

use std::{
    fs,
    path::PathBuf,
    sync::{Arc, Mutex, PoisonError},
};

use anyhow::Context;

use crate::{Error, Result, catalog::Catalog, config::Config, hairstyles::Hairstyles, meshes::Meshes, store::Store};

/// Folders, the catalog and the project database.
pub struct AppState {
    pub(crate) site: PathBuf,
    pub(crate) objects: PathBuf,
    pub(crate) library: PathBuf,
    pub(crate) catalog: Catalog,
    pub(crate) hairstyles: Hairstyles,
    pub(crate) meshes: Meshes,
    store: Option<Arc<Mutex<Store>>>,
}

impl AppState {
    /// Reads the catalog and opens the database.
    ///
    /// A database problem is reported but does not stop the editor from
    /// opening. Project requests then fail with [`Error::DatabaseUnavailable`].
    pub fn open(config: &Config) -> anyhow::Result<Self> {
        let routes = config.data.join("routes.json");
        let catalog = fs::read(&routes).with_context(|| routes.display().to_string())?;
        let store = Store::open(&config.database)
            .inspect_err(|error| eprintln!("Projects are unavailable. {error:#}"))
            .ok()
            .map(|store| Arc::new(Mutex::new(store)));
        Ok(Self {
            site: config.site.clone(),
            objects: config.data.join("objects"),
            library: config.library.clone(),
            catalog: serde_json::from_slice(&catalog).with_context(|| routes.display().to_string())?,
            hairstyles: Hairstyles::new(&config.projects),
            meshes: Meshes::new(&config.projects),
            store,
        })
    }

    /// Runs `work` on the database, away from the async threads.
    pub(crate) async fn with_store<T: Send + 'static>(
        &self,
        work: impl FnOnce(&mut Store) -> Result<T> + Send + 'static,
    ) -> Result<T> {
        let store = self.store.clone().ok_or(Error::DatabaseUnavailable)?;
        tokio::task::spawn_blocking(move || {
            // Every write is a transaction, so a panic cannot leave half a change.
            work(&mut store.lock().unwrap_or_else(PoisonError::into_inner))
        })
        .await?
    }
}
