//! Personal hairstyles: `.hair` files in the `Hairstyles` folder of the
//! Projects folder. The folder is only ever read, never created or changed.

use std::{
    fs::{self, Metadata},
    io::ErrorKind,
    path::{Path, PathBuf},
};

use serde::Serialize;

use crate::{Error, Result, disk, names};

/// The largest `.hair` file.
pub const STYLE_LIMIT: u64 = 130_000_000;
/// The largest thumbnail.
pub const PREVIEW_LIMIT: u64 = 512_000;

/// One row of the hairstyle list.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Hairstyle {
    /// The filename with its extension.
    pub file: String,
    /// The filename without its extension.
    pub name: String,
    /// Milliseconds since 1970.
    pub updated: u64,
    /// Bytes.
    pub size: u64,
    /// Changes when the file changes. Send it back to read the file.
    pub version: String,
    /// Whether a JPEG with the same name can be shown.
    pub has_thumbnail: bool,
}

/// The hairstyle folder.
#[derive(Debug, Clone)]
pub struct Hairstyles {
    projects: PathBuf,
    folder: PathBuf,
}

impl Hairstyles {
    /// Uses the `Hairstyles` folder inside `projects`. It may be missing.
    pub fn new(projects: &Path) -> Self {
        Self { projects: projects.to_owned(), folder: projects.join("Hairstyles") }
    }

    /// Lists usable styles, newest first, without opening them. The library
    /// can hold hundreds of megabytes.
    pub fn list(&self) -> Result<Vec<Hairstyle>> {
        match self.check_folder() {
            Err(Error::HairstylesNotFound) => return Ok(Vec::new()),
            other => other?,
        }
        let mut styles = Vec::new();
        for entry in fs::read_dir(&self.folder)? {
            let Ok(file) = entry?.file_name().into_string() else { continue };
            if !names::is_hairstyle(&file) {
                continue;
            }
            let Some(info) = self.inspect(&file)?.filter(|info| (1..=STYLE_LIMIT).contains(&info.len())) else {
                continue;
            };
            let preview = self.inspect(&preview_name(&file))?;
            styles.push(Hairstyle {
                name: names::stem(&file).to_owned(),
                updated: disk::modified(&info),
                size: info.len(),
                version: disk::version(&info),
                has_thumbnail: preview.is_some_and(|info| (1..=PREVIEW_LIMIT).contains(&info.len())),
                file,
            });
        }
        styles.sort_by(|a, b| b.updated.cmp(&a.updated).then_with(|| a.file.cmp(&b.file)));
        Ok(styles)
    }

    /// Reads the version of a style that was listed.
    pub fn read(&self, file: &str, expected: Option<&str>) -> Result<Vec<u8>> {
        let style = self.current(file, expected)?;
        let bytes = self.read_file(file, &style, STYLE_LIMIT)?;
        self.current(file, expected)?;
        if bytes.starts_with(b"PK\x03\x04") { Ok(bytes) } else { Err(Error::InvalidHairstyle) }
    }

    /// Reads the thumbnail of the version of a style that was listed.
    pub fn preview(&self, file: &str, expected: Option<&str>) -> Result<Vec<u8>> {
        self.current(file, expected)?;
        let name = preview_name(file);
        let preview = self.inspect(&name)?.ok_or(Error::HairstylePreviewNotFound)?;
        let bytes = self.read_file(&name, &preview, PREVIEW_LIMIT)?;
        self.current(file, expected)?;
        if bytes.starts_with(&[0xff, 0xd8]) { Ok(bytes) } else { Err(Error::InvalidHairstylePreview) }
    }

    // A link could point anywhere on the computer, so neither folder may be one.
    fn check_folder(&self) -> Result<()> {
        for path in [&self.projects, &self.folder] {
            match fs::symlink_metadata(path) {
                Ok(info) if info.is_dir() => {}
                Ok(_) => return Err(Error::HairstylesNotLocal),
                Err(error) if error.kind() == ErrorKind::NotFound => return Err(Error::HairstylesNotFound),
                Err(error) => return Err(error.into()),
            }
        }
        Ok(())
    }

    // One missing or locked file must not hide the others.
    fn inspect(&self, name: &str) -> Result<Option<Metadata>> {
        disk::inspect(&self.folder.join(name))
    }

    fn current(&self, file: &str, expected: Option<&str>) -> Result<Metadata> {
        if !names::is_hairstyle(file) {
            return Err(Error::InvalidHairstyleName);
        }
        self.check_folder()?;
        let info = self.inspect(file)?.ok_or(Error::HairstyleNotFound)?;
        if info.len() > STYLE_LIMIT {
            return Err(Error::HairstyleTooLarge);
        }
        if expected == Some(disk::version(&info).as_str()) { Ok(info) } else { Err(Error::HairstyleChanged) }
    }

    fn read_file(&self, name: &str, listed: &Metadata, limit: u64) -> Result<Vec<u8>> {
        if listed.len() > limit {
            return Err(Error::HairstyleTooLarge);
        }
        disk::read(&self.folder.join(name), listed)?.ok_or(Error::HairstyleChanged)
    }
}

fn preview_name(file: &str) -> String {
    format!("{}.jpg", names::stem(file))
}
