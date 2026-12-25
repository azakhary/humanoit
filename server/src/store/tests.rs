use std::io::{Cursor, Write};

use tempfile::tempdir;
use zip::{ZipWriter, write::SimpleFileOptions};

use super::*;

fn project(preset: &str) -> Vec<u8> {
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let document = format!(r#"{{"preset":"{preset}"}}"#);
    for (name, data) in [("project.json", document.as_bytes()), ("thumbnail.jpg", &[255, 216, 7])] {
        zip.start_file(name, SimpleFileOptions::default()).unwrap();
        zip.write_all(data).unwrap();
    }
    zip.finish().unwrap().into_inner()
}
fn store() -> Store {
    Store::prepare(Connection::open_in_memory().unwrap()).unwrap()
}

mod save {
    use super::*;

    #[test]
    fn describes_the_new_project() {
        let saved = store().save("Mara.humanoit", None, &project("a")).unwrap();
        assert_eq!((saved.name.as_str(), saved.has_thumbnail), ("Mara", true));
        assert_eq!(saved.size, project("a").len() as i64);
    }

    #[test]
    fn needs_a_free_name_whatever_its_case() {
        let mut store = store();
        store.save("Mara.humanoit", None, &project("a")).unwrap();
        assert!(matches!(store.save("mara.humanoit", None, &project("b")), Err(Error::NameTaken)));
    }

    #[test]
    fn replaces_the_version_that_was_opened() {
        let mut store = store();
        let first = store.save("A.humanoit", None, &project("a")).unwrap();
        store.save("A.humanoit", Some(&first.version), &project("b")).unwrap();
        assert_eq!(store.read("A.humanoit").unwrap().bytes, project("b"));
    }

    #[test]
    fn refuses_a_version_that_was_replaced() {
        let mut store = store();
        let first = store.save("A.humanoit", None, &project("a")).unwrap();
        store.save("A.humanoit", Some(&first.version), &project("b")).unwrap();
        let stale = store.save("A.humanoit", Some(&first.version), &project("c"));
        assert!(matches!(stale, Err(Error::ProjectChanged)));
    }

    #[test]
    fn gives_identical_bytes_a_new_version() {
        let mut store = store();
        let first = store.save("A.humanoit", None, &project("a")).unwrap();
        let second = store.save("A.humanoit", Some(&first.version), &project("a")).unwrap();
        assert_ne!(first.version, second.version);
        let stale = store.save("A.humanoit", Some(&first.version), &project("a"));
        assert!(matches!(stale, Err(Error::ProjectChanged)));
    }

    #[test]
    fn refuses_a_version_for_a_project_that_is_gone() {
        let mut store = store();
        let first = store.save("A.humanoit", None, &project("a")).unwrap();
        store.delete("A.humanoit").unwrap();
        let gone = store.save("A.humanoit", Some(&first.version), &project("b"));
        assert!(matches!(gone, Err(Error::ProjectChanged)));
    }

    #[test]
    fn keeps_the_old_project_when_the_new_one_is_damaged() {
        let mut store = store();
        let first = store.save("A.humanoit", None, &project("a")).unwrap();
        assert!(matches!(store.save("A.humanoit", Some(&first.version), b"nope"), Err(Error::InvalidProject)));
        assert_eq!(store.read("A.humanoit").unwrap().bytes, project("a"));
    }
}

mod rename {
    use super::*;

    #[test]
    fn never_replaces_another_project() {
        let mut store = store();
        store.save("A.humanoit", None, &project("a")).unwrap();
        store.save("B.humanoit", None, &project("b")).unwrap();
        assert!(matches!(store.rename("A.humanoit", "b.humanoit"), Err(Error::NameTaken)));
    }

    #[test]
    fn can_change_only_the_case() {
        let mut store = store();
        store.save("A.humanoit", None, &project("a")).unwrap();
        assert_eq!(store.rename("A.humanoit", "a.humanoit").unwrap().file, "a.humanoit");
    }

    #[test]
    fn needs_a_project() {
        assert!(matches!(store().rename("C.humanoit", "D.humanoit"), Err(Error::ProjectNotFound)));
    }
}

mod delete {
    use super::*;

    #[test]
    fn hides_the_project() {
        let mut store = store();
        store.save("A.humanoit", None, &project("a")).unwrap();
        store.delete("A.humanoit").unwrap();
        assert!(matches!(store.read("A.humanoit"), Err(Error::ProjectNotFound)));
        assert!(store.list().unwrap().is_empty());
    }

    #[test]
    fn can_be_undone_once() {
        let mut store = store();
        store.save("A.humanoit", None, &project("a")).unwrap();
        let id = store.delete("A.humanoit").unwrap();
        assert_eq!(store.restore(id).unwrap().file, "A.humanoit");
        assert!(matches!(store.restore(id), Err(Error::ProjectNotFound)));
    }

    #[test]
    fn cannot_be_undone_over_a_new_project() {
        let mut store = store();
        store.save("A.humanoit", None, &project("a")).unwrap();
        let id = store.delete("A.humanoit").unwrap();
        store.save("A.humanoit", None, &project("b")).unwrap();
        assert!(matches!(store.restore(id), Err(Error::NameTaken)));
        assert_eq!(store.read("A.humanoit").unwrap().bytes, project("b"));
    }

    #[test]
    fn is_final_after_thirty_days() {
        let mut store = store();
        store.save("A.humanoit", None, &project("a")).unwrap();
        let id = store.delete("A.humanoit").unwrap();
        let mut recent = Store::prepare(store.db).unwrap();
        assert!(recent.restore(id).is_ok());
        recent.delete("A.humanoit").unwrap();
        recent.db.execute("UPDATE files SET deleted=?1", [now() - (TRASH_DAYS + 1) * DAY]).unwrap();
        let mut old = Store::prepare(recent.db).unwrap();
        assert!(matches!(old.restore(id), Err(Error::ProjectNotFound)));
    }
}

mod open {
    use super::*;

    #[test]
    fn finds_the_same_projects_after_a_restart() {
        let folder = tempdir().unwrap();
        let path = folder.path().join("nested/humanoit.sqlite");
        let mut store = Store::open(&path).unwrap();
        store.save("A.humanoit", None, &project("a")).unwrap();
        let id = store.id().to_owned();
        drop(store);
        let store = Store::open(&path).unwrap();
        assert_eq!((store.id(), store.read("A.humanoit").unwrap().bytes), (id.as_str(), project("a")));
    }

    #[cfg(unix)]
    #[test]
    fn makes_a_file_that_only_its_owner_can_read() {
        use std::os::unix::fs::PermissionsExt;
        let folder = tempdir().unwrap();
        let path = folder.path().join("humanoit.sqlite");
        Store::open(&path).unwrap();
        assert_eq!(fs::metadata(path).unwrap().permissions().mode() & 0o777, 0o600);
    }

    #[test]
    fn names_the_file_when_it_is_not_a_database() {
        let folder = tempdir().unwrap();
        let path = folder.path().join("humanoit.sqlite");
        fs::write(&path, "text that is not a database, and long enough to be read as one").unwrap();
        let error = Store::open(&path).err().unwrap();
        assert!(format!("{error:#}").contains("humanoit.sqlite"));
    }

    #[test]
    fn two_connections_cannot_both_replace_a_version() {
        let folder = tempdir().unwrap();
        let path = folder.path().join("humanoit.sqlite");
        let (mut one, mut two) = (Store::open(&path).unwrap(), Store::open(&path).unwrap());
        let first = one.save("A.humanoit", None, &project("a")).unwrap();
        one.save("A.humanoit", Some(&first.version), &project("b")).unwrap();
        let late = two.save("A.humanoit", Some(&first.version), &project("c"));
        assert!(matches!(late, Err(Error::ProjectChanged)));
    }
}

#[test]
fn a_damaged_project_is_reported_and_does_not_hide_the_others() {
    let mut store = store();
    store.save("A.humanoit", None, &project("a")).unwrap();
    store.save("B.humanoit", None, &project("b")).unwrap();
    store.db.execute("UPDATE files SET bytes=x'00' WHERE file='A.humanoit'", []).unwrap();
    assert!(matches!(store.read("A.humanoit"), Err(Error::ProjectDamaged)));
    assert_eq!(store.read("B.humanoit").unwrap().bytes, project("b"));
    assert_eq!(store.list().unwrap().len(), 2);
}
