//! Projects in one SQLite file.

mod schema;

use std::{
    fs,
    path::Path,
    time::{SystemTime, UNIX_EPOCH},
};

use anyhow::Context;
use rusqlite::{Connection, OptionalExtension, Row, Transaction, TransactionBehavior, params};
use serde::Serialize;

use crate::{Error, Result, digest::sha256, names, project};

const TRASH_DAYS: i64 = 30;
const DAY: i64 = 86_400_000;
const COLUMNS: &str = "file, updated, size, version || '-' || revision, thumbnail IS NOT NULL";

/// One row of the project list.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Metadata {
    /// The filename with its extension.
    pub file: String,
    /// The filename without its extension.
    pub name: String,
    /// Milliseconds since 1970.
    pub updated: i64,
    /// Bytes.
    pub size: i64,
    /// Changes with every save. Send it back to replace the project.
    pub version: String,
    /// Whether the list can show a picture.
    pub has_thumbnail: bool,
}

impl TryFrom<&Row<'_>> for Metadata {
    type Error = rusqlite::Error;

    fn try_from(row: &Row<'_>) -> rusqlite::Result<Self> {
        let file: String = row.get(0)?;
        Ok(Self {
            name: names::stem(&file).to_owned(),
            file,
            updated: row.get(1)?,
            size: row.get(2)?,
            version: row.get(3)?,
            has_thumbnail: row.get(4)?,
        })
    }
}

/// A project or mesh with its content.
#[derive(Debug, PartialEq)]
pub struct Document {
    /// The exact bytes that were saved.
    pub bytes: Vec<u8>,
    /// See [`Metadata::version`].
    pub version: String,
    /// See [`Metadata::updated`].
    pub updated: i64,
}

/// The project database.
pub struct Store {
    db: Connection,
    id: String,
}

impl Store {
    /// Opens the database, creating it and its folder when missing.
    pub fn open(path: &Path) -> anyhow::Result<Self> {
        let open = || {
            if let Some(folder) = path.parent() {
                fs::create_dir_all(folder)?;
            }
            let db = Connection::open(path)?;
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                fs::set_permissions(path, fs::Permissions::from_mode(0o600))?;
            }
            Self::prepare(db)
        };
        open().with_context(|| path.display().to_string())
    }

    fn prepare(mut db: Connection) -> anyhow::Result<Self> {
        schema::prepare(&mut db)?;
        db.execute("DELETE FROM files WHERE deleted < ?1", [now() - TRASH_DAYS * DAY])?;
        db.execute_batch("PRAGMA incremental_vacuum;")?;
        let id = db.query_row("SELECT value FROM settings WHERE key='id'", [], |row| row.get(0))?;
        Ok(Self { db, id })
    }

    /// Identifies this database, so a tab never saves into another one.
    pub fn id(&self) -> &str {
        &self.id
    }

    /// Every project, newest first.
    pub fn list(&self) -> Result<Vec<Metadata>> {
        let mut query = self.db.prepare_cached(&format!(
            "SELECT {COLUMNS} FROM files WHERE kind='project' AND deleted IS NULL ORDER BY updated DESC, file"
        ))?;
        let rows = query.query_map([], |row| Metadata::try_from(row))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Reads a project and checks it against its hash.
    pub fn read(&self, file: &str) -> Result<Document> {
        let (document, hash) = self
            .db
            .query_row(
                "SELECT bytes, version || '-' || revision, updated, version
                 FROM files WHERE file=?1 COLLATE NOCASE AND deleted IS NULL",
                [file],
                |row| {
                    let document = Document { bytes: row.get(0)?, version: row.get(1)?, updated: row.get(2)? };
                    Ok((document, row.get::<_, String>(3)?))
                },
            )
            .optional()?
            .ok_or(Error::ProjectNotFound)?;
        if sha256(&document.bytes) == hash { Ok(document) } else { Err(Error::ProjectDamaged) }
    }

    /// The JPEG saved with a project.
    pub fn thumbnail(&self, file: &str) -> Result<Vec<u8>> {
        let sql = "SELECT thumbnail FROM files WHERE file=?1 COLLATE NOCASE AND deleted IS NULL";
        let found: Option<Option<Vec<u8>>> = self.db.query_row(sql, [file], |row| row.get(0)).optional()?;
        found.ok_or(Error::ProjectNotFound)?.ok_or(Error::NoPreview)
    }

    /// Saves a project.
    ///
    /// `expected` is the version the editor opened. Without one, only a free
    /// name can be used, so nothing is overwritten by accident.
    pub fn save(&mut self, file: &str, expected: Option<&str>, bytes: &[u8]) -> Result<Metadata> {
        let thumbnail = project::check(bytes)?;
        let (hash, size) = (sha256(bytes), bytes.len() as i64);
        self.write(|tx| match (find(tx, file)?, expected) {
            (None, None) => {
                tx.execute(
                    "INSERT INTO files(kind, file, updated, size, version, thumbnail, bytes)
                     VALUES('project', ?1, ?2, ?3, ?4, ?5, ?6)",
                    params![file, now(), size, hash, thumbnail, bytes],
                )?;
                Ok(tx.last_insert_rowid())
            }
            (Some(_), None) => Err(Error::NameTaken),
            (Some((id, version)), Some(expected)) if version == expected => {
                tx.execute(
                    "UPDATE files SET updated=?2, size=?3, version=?4, thumbnail=?5, bytes=?6, revision=revision+1
                     WHERE id=?1",
                    params![id, now(), size, hash, thumbnail, bytes],
                )?;
                Ok(id)
            }
            _ => Err(Error::ProjectChanged),
        })
    }

    /// Renames a project. It never replaces another one.
    pub fn rename(&mut self, file: &str, to: &str) -> Result<Metadata> {
        self.write(|tx| {
            let (id, _) = find(tx, file)?.ok_or(Error::ProjectNotFound)?;
            tx.execute("UPDATE files SET file=?2 WHERE id=?1", params![id, to])?;
            Ok(id)
        })
    }

    /// Deletes a project and returns the id for [`Store::restore`]. The
    /// content is erased 30 days later.
    pub fn delete(&mut self, file: &str) -> Result<i64> {
        let tx = self.db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let (id, _) = find(&tx, file)?.ok_or(Error::ProjectNotFound)?;
        tx.execute("UPDATE files SET deleted=?2 WHERE id=?1", params![id, now()])?;
        tx.commit()?;
        Ok(id)
    }

    /// Brings back a deleted project, unless its name is in use again.
    pub fn restore(&mut self, id: i64) -> Result<Metadata> {
        self.write(|tx| {
            match tx.execute("UPDATE files SET deleted=NULL WHERE id=?1 AND deleted IS NOT NULL", [id])? {
                0 => Err(Error::ProjectNotFound),
                _ => Ok(id),
            }
        })
    }

    fn write(&mut self, action: impl FnOnce(&Transaction<'_>) -> Result<i64>) -> Result<Metadata> {
        let tx = self.db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let id = action(&tx)?;
        let sql = format!("SELECT {COLUMNS} FROM files WHERE id=?1");
        let saved = tx.query_row(&sql, [id], |row| Metadata::try_from(row))?;
        tx.commit()?;
        Ok(saved)
    }
}

fn find(tx: &Transaction<'_>, file: &str) -> Result<Option<(i64, String)>> {
    let sql = "SELECT id, version || '-' || revision FROM files WHERE file=?1 COLLATE NOCASE AND deleted IS NULL";
    Ok(tx.query_row(sql, [file], |row| Ok((row.get(0)?, row.get(1)?))).optional()?)
}

fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .ok()
        .and_then(|time| i64::try_from(time.as_millis()).ok())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests;
