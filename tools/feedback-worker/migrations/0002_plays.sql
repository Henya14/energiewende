-- Adds the play statistics table. Run once on the existing database:
--   npx wrangler d1 execute energiewende-feedback --remote --file=migrations/0002_plays.sql
CREATE TABLE IF NOT EXISTS plays (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  client_at TEXT NOT NULL,
  player TEXT NOT NULL,
  session TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('start', 'day', 'pick', 'end', 'beat')),
  data TEXT NOT NULL,
  geo_country TEXT,
  city TEXT,
  device TEXT,
  lang TEXT,
  version TEXT,
  sender TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS plays_player_time ON plays (player, created_at);
CREATE INDEX IF NOT EXISTS plays_sender_time ON plays (sender, created_at);
