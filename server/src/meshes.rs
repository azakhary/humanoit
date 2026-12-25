//! GLB exports and meshes to fit: plain files in the Projects folder, so
//! Blender, game engines and local scripts can use them too.

use std::{
    fs::{self, OpenOptions},
    io::Write,
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
};

use crate::{
    Error, Result, disk, names,
    project::{self, SIZE_LIMIT},
    store::{Document, Metadata},
};

static NEXT: AtomicU64 = AtomicU64::new(0);

/// The meshes in the Projects folder.
#[derive(Debug, Clone)]
pub struct Meshes {
    folder: PathBuf,
}

impl Meshes {
    /// Uses `projects`. The folder is created by the first export.
    pub fn new(projects: &Path) -> Self {
        Self { folder: projects.to_owned() }
    }

    /// Reads a GLB or OBJ.
    pub fn read(&self, file: &str) -> Result<Document> {
        if !names::is_mesh(file) {
            return Err(Error::InvalidMeshName);
        }
        let path = self.folder.join(file);
        let info = disk::inspect(&path)?.ok_or(Error::MeshNotFound)?;
        if info.len() > SIZE_LIMIT as u64 {
            return Err(Error::MeshTooLarge);
        }
        Ok(Document {
            bytes: disk::read(&path, &info)?.ok_or(Error::MeshChanged)?,
            version: disk::version(&info),
            updated: updated(&info),
        })
    }

    /// Writes a complete GLB under a free name. It never replaces a file.
    pub fn save(&self, file: &str, bytes: &[u8]) -> Result<Metadata> {
        project::check_glb(bytes)?;
        fs::create_dir_all(&self.folder).map_err(disk::write_error)?;
        let count = NEXT.fetch_add(1, Ordering::Relaxed);
        let draft = Draft(self.folder.join(format!(".export-{}-{count}.tmp", std::process::id())));
        let mut options = OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        let mut output = options.open(&draft.0).map_err(disk::write_error)?;
        output.write_all(bytes).and_then(|()| output.sync_all()).map_err(disk::write_error)?;
        // A link fails when the name is taken. A rename would replace the file.
        let path = self.folder.join(file);
        fs::hard_link(&draft.0, &path).map_err(disk::write_error)?;
        drop(draft);
        let info = disk::inspect(&path)?.ok_or(Error::MeshNotFound)?;
        Ok(Metadata {
            file: file.to_owned(),
            name: names::stem(file).to_owned(),
            updated: updated(&info),
            size: i64::try_from(info.len()).unwrap_or(i64::MAX),
            version: disk::version(&info),
            has_thumbnail: false,
        })
    }
}

fn updated(info: &fs::Metadata) -> i64 {
    i64::try_from(disk::modified(info)).unwrap_or(i64::MAX)
}

struct Draft(PathBuf);

impl Drop for Draft {
    fn drop(&mut self) {
        // The name starts with a dot, so a file left behind is never listed.
        let _ = fs::remove_file(&self.0);
    }
}
