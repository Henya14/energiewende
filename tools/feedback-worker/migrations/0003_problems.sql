-- Adds the anonymous problem counters. Run once on the existing database, BEFORE the deploy
-- (the nightly clean-up deletes from all tables in one transaction and would fail without this one):
--   npx wrangler d1 execute energiewende-feedback --remote --file=migrations/0003_problems.sql
CREATE TABLE IF NOT EXISTS problems (
  day TEXT NOT NULL,
  source TEXT NOT NULL,
  kind TEXT NOT NULL,
  place TEXT NOT NULL,
  detail TEXT NOT NULL,
  device TEXT NOT NULL,
  version TEXT NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (day, source, kind, place, detail, device, version)
);
