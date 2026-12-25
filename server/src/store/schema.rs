//! Database setup. `PRAGMA user_version` counts the migrations already run.

use std::time::Duration;

use anyhow::{Context, bail};
use rusqlite::{Connection, TransactionBehavior};

const MIGRATIONS: [&str; 2] =
    [include_str!("../../migrations/0001_initial.sql"), include_str!("../../migrations/0002_revision.sql")];
const BUSY_TIMEOUT: Duration = Duration::from_secs(10);

/// Brings the database up to date in one transaction.
pub fn prepare(db: &mut Connection) -> anyhow::Result<()> {
    db.busy_timeout(BUSY_TIMEOUT)?;
    // auto_vacuum only takes effect before the first table exists.
    db.execute_batch("PRAGMA auto_vacuum=INCREMENTAL; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;")?;
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let done: u32 = tx.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    let done = done as usize;
    if done > MIGRATIONS.len() {
        bail!("this database was written by a newer Humanoit");
    }
    for (index, sql) in MIGRATIONS.iter().enumerate().skip(done) {
        tx.execute_batch(sql).with_context(|| format!("migration {}", index + 1))?;
    }
    tx.pragma_update(None, "user_version", MIGRATIONS.len() as i64)?;
    tx.commit()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn version(db: &Connection) -> usize {
        db.query_row("PRAGMA user_version", [], |row| row.get::<_, u32>(0)).unwrap() as usize
    }

    #[test]
    fn an_older_database_keeps_its_projects() {
        let mut db = Connection::open_in_memory().unwrap();
        db.execute_batch(MIGRATIONS[0]).unwrap();
        db.execute_batch(
            "INSERT INTO files(kind,file,updated,size,version,bytes) VALUES('project','A.humanoit',1,1,'v',x'00');
             PRAGMA user_version=1;",
        )
        .unwrap();
        prepare(&mut db).unwrap();
        let row: (String, i64) =
            db.query_row("SELECT file, revision FROM files", [], |row| Ok((row.get(0)?, row.get(1)?))).unwrap();
        assert_eq!((row, version(&db)), (("A.humanoit".into(), 1), MIGRATIONS.len()));
    }

    #[test]
    fn running_again_changes_nothing() {
        let mut db = Connection::open_in_memory().unwrap();
        prepare(&mut db).unwrap();
        prepare(&mut db).unwrap();
        assert_eq!(version(&db), MIGRATIONS.len());
    }

    #[test]
    fn a_database_from_a_newer_version_is_left_alone() {
        let mut db = Connection::open_in_memory().unwrap();
        db.execute_batch("PRAGMA user_version=99").unwrap();
        assert!(prepare(&mut db).unwrap_err().to_string().contains("newer"));
        assert_eq!(version(&db), 99);
    }
}
