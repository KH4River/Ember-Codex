-- =====================================================================
-- 084_own_packs.sql  -  which packs the player writes in the app
--
-- Only a pack the player made may be edited in place. A pack that came from a
-- file, the SRD included, belongs to its author, and editing it would be lost
-- when the author's next version replaces it. The mark is the app's, so a pack
-- file never carries it.
-- =====================================================================

ALTER TABLE source ADD COLUMN is_own INTEGER NOT NULL DEFAULT 0
  CHECK (is_own IN (0, 1));

UPDATE source SET is_own = 1 WHERE slug = 'ember-custom';

PRAGMA user_version = 84;