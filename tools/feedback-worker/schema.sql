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
  -- Which game sent it: 'energiewende', 'felgen-trader' or 'cookita'.
  source TEXT NOT NULL DEFAULT 'energiewende'
);
CREATE INDEX IF NOT EXISTS feedback_sender_time ON feedback (sender, created_at);

-- Play statistics (2026-12-17), only from players who said yes in the game.
-- Pseudonymous: `player` is a random id the browser made after the yes (no
-- name, no IP); a "no" later deletes it in the browser. Read with:
--   SELECT created_at, player, city, kind, data FROM plays ORDER BY created_at DESC LIMIT 100;
-- An existing database gets this table with migrations/0002_plays.sql.
CREATE TABLE IF NOT EXISTS plays (
  -- Chosen by the game, one per event: a retry sends the same id and is ignored.
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  -- When it happened in the game (the browser's clock), ISO text.
  client_at TEXT NOT NULL,
  player TEXT NOT NULL,
  -- One game from start to end (a loaded save goes on in a new session).
  session TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('start', 'day', 'pick', 'end', 'beat')),
  -- Small JSON object with the game facts of the event.
  data TEXT NOT NULL,
  -- Where: what Cloudflare reads from the connection, never the IP itself.
  geo_country TEXT,
  city TEXT,
  device TEXT,
  lang TEXT,
  version TEXT,
  -- SHA-256 of the IP with the secret salt: only for the spam limit.
  sender TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS plays_player_time ON plays (player, created_at);
CREATE INDEX IF NOT EXISTS plays_sender_time ON plays (sender, created_at);

-- Problem counters (2026-12-29), sent by Cocinita when something breaks. Anonymous: only counts,
-- no row per person, no id, no IP or hash of it, no place on earth, no time of day. Read with:
--   SELECT * FROM problems ORDER BY day DESC, n DESC;
-- An existing database gets this table with migrations/0003_problems.sql.
CREATE TABLE IF NOT EXISTS problems (
  day TEXT NOT NULL,
  source TEXT NOT NULL,
  -- What broke (rules.js PROBLEM_KINDS).
  kind TEXT NOT NULL,
  -- Where in the game: dish and step ('P3 J9') or 'map'.
  place TEXT NOT NULL,
  -- For errors the kind and the spot in the code, never the message. '' = none.
  detail TEXT NOT NULL,
  -- Rough, from the browser's name: 'iPhone 17', 'Android 14', 'Mac'.
  device TEXT NOT NULL,
  -- When the running game was built.
  version TEXT NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (day, source, kind, place, detail, device, version)
);

-- Visit counters (2026-12-29): how often Cocinita was opened, per day and country. Anonymous like
-- problems, and a table of its own on purpose: country next to phone and problem could point to one person.
-- Never add city, device or time here. Read with:
--   SELECT country, SUM(n) AS visits FROM visits GROUP BY country ORDER BY visits DESC;
-- An existing database gets this table with migrations/0004_visits.sql.
CREATE TABLE IF NOT EXISTS visits (
  day TEXT NOT NULL,
  source TEXT NOT NULL,
  -- Two letters from Cloudflare ('HU'), '??' = unknown.
  country TEXT NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (day, source, country)
);
