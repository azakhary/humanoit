CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
INSERT INTO settings VALUES('id', 'sqlite-' || lower(hex(randomblob(8))));

CREATE TABLE files(
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('project','mesh')),
  file TEXT NOT NULL,
  updated INTEGER NOT NULL,
  size INTEGER NOT NULL,
  version TEXT NOT NULL,
  deleted INTEGER,
  thumbnail BLOB,
  bytes BLOB NOT NULL
) STRICT;

-- A deleted project keeps its row, so only live names must be unique.
CREATE UNIQUE INDEX files_name ON files(file COLLATE NOCASE) WHERE deleted IS NULL;
