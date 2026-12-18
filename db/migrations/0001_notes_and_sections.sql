-- Adds recipe notes (tips, source) and ingredient sections ("for the dough", "for the filling").
-- Run once on an existing database:
--   npx wrangler d1 execute cooking-book-db --remote --file=./db/migrations/0001_notes_and_sections.sql
ALTER TABLE recipes ADD COLUMN notes TEXT;
ALTER TABLE ingredients ADD COLUMN section TEXT;
