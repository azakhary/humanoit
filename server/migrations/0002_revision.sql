-- `version` is the hash of the bytes. Two saves of the same bytes are still
-- two saves, so a stale tab must be able to tell them apart.
ALTER TABLE files ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
