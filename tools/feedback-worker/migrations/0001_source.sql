-- Adds the game the feedback came from. Run once on the existing database:
--   npx wrangler d1 execute energiewende-feedback --remote --file=migrations/0001_source.sql
-- Old rows and the current Energiewende game (which sends no source) get 'energiewende'.
ALTER TABLE feedback ADD COLUMN source TEXT NOT NULL DEFAULT 'energiewende';
