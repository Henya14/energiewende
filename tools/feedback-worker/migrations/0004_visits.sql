-- Adds the anonymous visit counters. Run once on the existing database, BEFORE the deploy
-- (the nightly clean-up deletes from all tables in one transaction and would fail without this one):
--   npx wrangler d1 execute energiewende-feedback --remote --file=migrations/0004_visits.sql
CREATE TABLE IF NOT EXISTS visits (
  day TEXT NOT NULL,
  source TEXT NOT NULL,
  country TEXT NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (day, source, country)
);
