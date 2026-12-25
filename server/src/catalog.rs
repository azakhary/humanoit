//! Files that must match a known size and hash before they are served.
//! `scripts/server-data.mjs` writes the catalog from the private asset folder.

use std::{collections::HashMap, fs, path::Path};

use serde::Deserialize;

use crate::digest::sha256;

/// The expected content of one file.
#[derive(Debug, Clone, Deserialize)]
pub struct Pin {
    /// Lowercase hex, also the name of the file on disk.
    pub sha256: String,
    /// The exact size.
    pub bytes: u64,
}

/// Every private file the backend may serve.
#[derive(Debug, Default, Deserialize)]
pub struct Catalog {
    /// Character files by URL path.
    pub routes: HashMap<String, Pin>,
    /// Library files by key, like `library/<hash>`.
    pub library: HashMap<String, Pin>,
}

impl Pin {
    /// Reads the file from `folder`. Returns `None` when it is missing,
    /// damaged or a link.
    pub fn read(&self, folder: &Path) -> Option<Vec<u8>> {
        let path = folder.join(&self.sha256);
        let info = fs::symlink_metadata(&path).ok()?;
        if !info.is_file() || info.len() != self.bytes {
            return None;
        }
        let data = fs::read(&path).ok()?;
        (sha256(&data) == self.sha256).then_some(data)
    }
}

#[cfg(test)]
mod tests {
    use tempfile::{TempDir, tempdir};

    use super::*;

    fn stored(data: &[u8], on_disk: &[u8]) -> (TempDir, Pin) {
        let folder = tempdir().unwrap();
        let pin = Pin { sha256: sha256(data), bytes: data.len() as u64 };
        fs::write(folder.path().join(&pin.sha256), on_disk).unwrap();
        (folder, pin)
    }

    #[test]
    fn a_file_that_matches_is_returned() {
        let (folder, pin) = stored(b"body", b"body");
        assert_eq!(pin.read(folder.path()).unwrap(), b"body");
    }

    #[test]
    fn a_file_with_another_size_or_content_is_refused() {
        for on_disk in [b"evil".as_slice(), b"bod"] {
            let (folder, pin) = stored(b"body", on_disk);
            assert!(pin.read(folder.path()).is_none());
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_link_is_refused_even_when_its_target_matches() {
        let (folder, pin) = stored(b"body", b"body");
        let path = folder.path().join(&pin.sha256);
        fs::rename(&path, folder.path().join("target")).unwrap();
        std::os::unix::fs::symlink(folder.path().join("target"), &path).unwrap();
        assert!(pin.read(folder.path()).is_none());
    }
}
