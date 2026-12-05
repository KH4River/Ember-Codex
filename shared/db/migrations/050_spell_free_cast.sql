-- =====================================================================
-- 050_spell_free_cast.sql  -  a feature casts one fixed spell without a slot
--
-- The Paladin's Divine Smite is a spell the class always has, and the
-- feature lets it be cast once per Long Rest without a slot. The row names
-- the feature and the spell; the sheet reads it into the spell's action and
-- prints the rest boundary. A spell chosen by the player uses the feature's
-- `free_cast` rule instead.
-- =====================================================================

CREATE TABLE spell_free_cast (
  feature_id INTEGER NOT NULL REFERENCES feature (id) ON DELETE CASCADE,
  spell_id   INTEGER NOT NULL REFERENCES spell (id) ON DELETE CASCADE,
  interval   TEXT    NOT NULL CHECK (interval IN ('short_rest', 'long_rest')),
  PRIMARY KEY (feature_id, spell_id)
) STRICT;

PRAGMA user_version = 50;