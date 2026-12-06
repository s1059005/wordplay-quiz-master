CREATE TABLE IF NOT EXISTS sync_spaces (
  space_key TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
