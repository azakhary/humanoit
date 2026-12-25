//! Reads one plain file without following links or mixing two versions of it.

use std::{
    fs::{self, File, Metadata},
    io::{ErrorKind, Read},
    path::Path,
    time::UNIX_EPOCH,
};

use crate::{Error, Result, digest::sha256};

/// The details of a plain file, or `None` when it is missing, locked or a link.
pub fn inspect(path: &Path) -> Result<Option<Metadata>> {
    match fs::symlink_metadata(path) {
        Ok(info) => Ok(info.is_file().then_some(info)),
        Err(error) if matches!(error.kind(), ErrorKind::NotFound | ErrorKind::PermissionDenied) => Ok(None),
        Err(error) => Err(error.into()),
    }
}

/// Reads the file that was inspected, or `None` when it changed since.
pub fn read(path: &Path, inspected: &Metadata) -> Result<Option<Vec<u8>>> {
    let mut file = File::open(path)?;
    // Opening follows links, but a swapped file has another identity.
    if version(&file.metadata()?) != version(inspected) {
        return Ok(None);
    }
    let mut bytes = Vec::with_capacity(usize::try_from(inspected.len()).unwrap_or_default());
    Read::by_ref(&mut file).take(inspected.len() + 1).read_to_end(&mut bytes)?;
    let same = version(&file.metadata()?) == version(inspected) && bytes.len() as u64 == inspected.len();
    Ok(same.then_some(bytes))
}

/// Milliseconds since 1970.
pub fn modified(info: &Metadata) -> u64 {
    info.modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .and_then(|time| u64::try_from(time.as_millis()).ok())
        .unwrap_or_default()
}

/// Changes when the file is edited or replaced.
pub fn version(info: &Metadata) -> String {
    #[cfg(unix)]
    let identity = {
        use std::os::unix::fs::MetadataExt;
        format!("{}:{}:{}:{}", info.dev(), info.ino(), info.ctime(), info.ctime_nsec())
    };
    #[cfg(not(unix))]
    let identity = format!("{:?}", info.created().ok());
    sha256(format!("{identity}:{}:{:?}", info.len(), info.modified().ok()).as_bytes())
}

/// Turns a full disk into a message people can act on.
pub fn write_error(error: std::io::Error) -> Error {
    match error.kind() {
        ErrorKind::StorageFull | ErrorKind::QuotaExceeded => Error::DiskFull,
        ErrorKind::AlreadyExists => Error::NameTaken,
        _ => Error::FolderNotWritable(error),
    }
}
