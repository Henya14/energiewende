-- Feedback from the game. Read it in the Cloudflare dashboard:
-- Workers & Pages -> D1 -> energiewende-feedback -> Console:
--   SELECT created_at, source, category, day, mode, version, text FROM feedback ORDER BY created_at DESC;
-- An existing database gets the source column with migrations/0001_source.sql.
CREATE TABLE IF NOT EXISTS feedback (
  -- Chosen by the game, one per message: a retry sends the same id and is ignored.
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('bug', 'idea', 'balance')),
  text TEXT NOT NULL,
  day INTEGER,
  mode TEXT,
  version TEXT,
  -- SHA-256 of the IP with a secret salt: only for the spam limit, never the IP itself.
  sender TEXT NOT NULL,
  -- Which game sent it: 'energiewende' or 'felgen-trader'.
  source TEXT NOT NULL DEFAULT 'energiewende'
);
CREATE INDEX IF NOT EXISTS feedback_sender_time ON feedback (sender, created_at);
