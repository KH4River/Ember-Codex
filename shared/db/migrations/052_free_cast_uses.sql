-- =====================================================================
-- 052_free_cast_uses.sql  -  the one-use pool behind a free cast
--
-- The free cast is tracked, not enforced: the spell's action spends one use
-- from a resource with the feature's rest recovery, and the sheet lets the
-- player cast again at zero. The feature names the pool for a spell it chose,
-- and `spell_free_cast` names it for a fixed spell. A pool is optional, so an
-- at-will free cast (Spell Mastery) spends nothing. The feature link is its
-- own table so the feature does not reference a row written after it.
-- =====================================================================

CREATE TABLE feature_free_cast_resource (
  feature_id  INTEGER PRIMARY KEY REFERENCES feature (id) ON DELETE CASCADE,
  resource_id INTEGER NOT NULL REFERENCES resource (id) ON DELETE CASCADE
) STRICT;

ALTER TABLE spell_free_cast ADD COLUMN resource_id INTEGER
  REFERENCES resource (id) ON DELETE SET NULL;

PRAGMA user_version = 52;