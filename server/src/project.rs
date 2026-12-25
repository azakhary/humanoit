//! Checks a project before it is stored. A damaged or incomplete transfer
//! must never replace a working project. The budgets and hash checks match
//! `src/platform/project-file.js`.

use std::{
    collections::HashMap,
    io::{Cursor, Read},
};

use serde_json::Value;
use zip::ZipArchive;

use crate::{
    Error, Result,
    digest::{is_sha256, sha256},
};

/// The largest upload.
pub const SIZE_LIMIT: usize = 256_000_000;

const UNPACKED_LIMIT: u64 = 350_000_000;
const THUMBNAIL_LIMIT: u64 = 512_000;
const FILE_LIMIT: usize = 256;
/// Files whose hash is stored in `project.json`.
const LINKED: [(&str, &str); 3] =
    [("faces.json", "faceLibraryHash"), ("lips.json", "lipLibraryHash"), ("wardrobe.json", "wardrobeHash")];

/// Checks a project archive and returns its thumbnail.
pub fn check(bytes: &[u8]) -> Result<Option<Vec<u8>>> {
    inspect(bytes).ok_or(Error::InvalidProject)
}

/// Checks the header of a binary glTF file.
pub fn check_glb(bytes: &[u8]) -> Result<()> {
    let word = |at: usize| {
        bytes.get(at..at + 4).and_then(|word| word.try_into().ok()).map(u32::from_le_bytes).map(|word| word as usize)
    };
    let complete = word(0) == Some(0x4654_6c67)
        && word(4) == Some(2)
        && word(8) == Some(bytes.len())
        && word(12).is_some_and(|json| json + 20 <= bytes.len())
        && word(16) == Some(0x4e4f_534a);
    if complete { Ok(()) } else { Err(Error::InvalidGlb) }
}

enum Entry {
    /// Assets are named by their hash and can be large, so only that is kept.
    Asset(String),
    Data(Vec<u8>),
}

fn budget(name: &str) -> Option<u64> {
    match name {
        "project.json" => Some(2_700_000),
        "faces.json" => Some(48_000_000),
        "wardrobe.json" => Some(32_000_000),
        "lips.json" => Some(25_000_000),
        "thumbnail.jpg" => Some(THUMBNAIL_LIMIT),
        _ => name.strip_prefix("assets/").is_some_and(is_sha256).then_some(UNPACKED_LIMIT),
    }
}

fn inspect(bytes: &[u8]) -> Option<Option<Vec<u8>>> {
    let mut files = unpack(bytes)?;
    let Entry::Data(document) = files.get("project.json")? else { return None };
    let document: Value = serde_json::from_slice(document).ok()?;
    let complete = (is_set(&document, "preset") || is_set(&document, "targets"))
        && linked_files_match(&files, &document)
        && attachments_match(&files, &document);
    if !complete {
        return None;
    }
    match files.remove("thumbnail.jpg") {
        None => Some(None),
        Some(Entry::Data(jpg)) if jpg.starts_with(&[0xff, 0xd8]) => Some(Some(jpg)),
        Some(_) => None,
    }
}

fn unpack(bytes: &[u8]) -> Option<HashMap<String, Entry>> {
    let mut archive = ZipArchive::new(Cursor::new(bytes)).ok()?;
    if archive.len() > FILE_LIMIT {
        return None;
    }
    let mut files = HashMap::with_capacity(archive.len());
    let mut total = 0;
    for index in 0..archive.len() {
        let entry = archive.by_index(index).ok()?;
        let (name, size) = (entry.name().ok()?.into_owned(), entry.size());
        total += size;
        if size > budget(&name)? || total > UNPACKED_LIMIT {
            return None;
        }
        // The stated size is untrusted, so stop reading one byte past it.
        let mut data = Vec::new();
        entry.take(size + 1).read_to_end(&mut data).ok()?;
        if data.len() as u64 != size {
            return None;
        }
        let entry = if name.starts_with("assets/") { Entry::Asset(sha256(&data)) } else { Entry::Data(data) };
        if files.insert(name, entry).is_some() {
            return None;
        }
    }
    Some(files)
}

fn is_set(document: &Value, key: &str) -> bool {
    document.get(key).is_some_and(|value| !value.is_null() && value != false && value != "" && value != 0)
}

fn linked_files_match(files: &HashMap<String, Entry>, document: &Value) -> bool {
    LINKED.iter().all(|(file, key)| {
        let found = files.get(*file).map(|entry| match entry {
            Entry::Data(data) => sha256(data),
            Entry::Asset(hash) => hash.clone(),
        });
        match (found, document.get(key)) {
            (None, None) => true,
            (found, expected) => found.is_some() && found.as_deref() == expected.and_then(Value::as_str),
        }
    })
}

fn attachments_match(files: &HashMap<String, Entry>, document: &Value) -> bool {
    let Some(attachments) = document.get("attachments").and_then(Value::as_object) else { return true };
    attachments.values().all(|item| {
        let Some(id) = item.get("id").and_then(Value::as_str).filter(|id| is_sha256(id)) else { return false };
        matches!(files.get(&format!("assets/{id}")), Some(Entry::Asset(hash)) if hash == id)
    })
}

#[cfg(test)]
mod tests {
    use std::io::Write;

    use zip::{ZipWriter, write::SimpleFileOptions};

    use super::*;

    const DOCUMENT: &[u8] = br#"{"preset":"asian"}"#;

    fn archive(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        for (name, data) in files {
            zip.start_file(*name, SimpleFileOptions::default()).unwrap();
            zip.write_all(data).unwrap();
        }
        zip.finish().unwrap().into_inner()
    }
    fn with_attachment(id: &str) -> Vec<u8> {
        format!(r#"{{"preset":"a","attachments":{{"body":{{"id":"{id}"}}}}}}"#).into_bytes()
    }

    mod check {
        use super::*;

        #[test]
        fn returns_the_thumbnail_of_a_complete_project() {
            let id = sha256(b"mesh");
            let bytes = archive(&[
                ("project.json", &with_attachment(&id)),
                (&format!("assets/{id}"), b"mesh"),
                ("thumbnail.jpg", &[0xff, 0xd8, 1]),
            ]);
            assert_eq!(check(&bytes).unwrap(), Some(vec![0xff, 0xd8, 1]));
        }

        #[test]
        fn accepts_a_project_without_a_thumbnail_or_preset() {
            assert_eq!(check(&archive(&[("project.json", br#"{"targets":{}}"#)])).unwrap(), None);
        }

        #[test]
        fn accepts_a_library_that_matches_its_hash() {
            let document = format!(r#"{{"preset":"a","lipLibraryHash":"{}"}}"#, sha256(b"{}"));
            assert!(check(&archive(&[("project.json", document.as_bytes()), ("lips.json", b"{}")])).is_ok());
        }

        #[test]
        fn refuses_a_truncated_archive() {
            let whole = archive(&[("project.json", DOCUMENT)]);
            assert!(check(&whole[..whole.len() - 8]).is_err());
            assert!(check(b"PK").is_err());
        }

        #[test]
        fn refuses_a_document_without_a_character() {
            assert!(check(&archive(&[("project.json", b"{}")])).is_err());
            assert!(check(&archive(&[("thumbnail.jpg", &[0xff, 0xd8])])).is_err());
        }

        #[test]
        fn refuses_files_that_do_not_belong_in_a_project() {
            for name in ["../escape", "notes.txt", "assets/short"] {
                assert!(check(&archive(&[("project.json", DOCUMENT), (name, b"x")])).is_err(), "{name}");
            }
        }

        #[test]
        fn refuses_a_library_that_is_missing_or_not_mentioned() {
            assert!(check(&archive(&[("project.json", DOCUMENT), ("faces.json", b"{}")])).is_err());
            assert!(check(&archive(&[("project.json", br#"{"preset":"a","wardrobeHash":"broken"}"#)])).is_err());
        }

        #[test]
        fn refuses_an_attachment_that_is_missing_or_changed() {
            let id = sha256(b"mesh");
            let document = with_attachment(&id);
            assert!(check(&archive(&[("project.json", &document)])).is_err());
            let changed = archive(&[("project.json", &document), (&format!("assets/{id}"), b"other")]);
            assert!(check(&changed).is_err());
        }

        #[test]
        fn refuses_a_thumbnail_that_is_not_a_jpeg_or_is_too_large() {
            let mut large = vec![0; THUMBNAIL_LIMIT as usize + 1];
            large[..2].copy_from_slice(&[0xff, 0xd8]);
            for jpg in [b"text".as_slice(), &large] {
                assert!(check(&archive(&[("project.json", DOCUMENT), ("thumbnail.jpg", jpg)])).is_err());
            }
        }

        #[test]
        fn refuses_too_many_files() {
            let names: Vec<_> = (0..FILE_LIMIT).map(|n| format!("assets/{n:064x}")).collect();
            let mut files: Vec<(&str, &[u8])> = names.iter().map(|name| (name.as_str(), b"".as_slice())).collect();
            files.push(("project.json", DOCUMENT));
            assert!(check(&archive(&files)).is_err());
        }
    }

    mod check_glb {
        use super::*;

        const GLB: &[u8] = b"glTF\x02\0\0\0\x18\0\0\0\x04\0\0\0JSON{}  ";

        #[test]
        fn accepts_a_complete_file() {
            assert!(check_glb(GLB).is_ok());
        }

        #[test]
        fn refuses_a_file_cut_at_any_length() {
            for length in 0..GLB.len() {
                assert!(check_glb(&GLB[..length]).is_err(), "{length}");
            }
        }

        #[test]
        fn refuses_a_json_chunk_longer_than_the_file() {
            let mut bytes = GLB.to_vec();
            bytes[12..16].copy_from_slice(&u32::MAX.to_le_bytes());
            assert!(check_glb(&bytes).is_err());
        }
    }
}
