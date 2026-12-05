-- =====================================================================
-- 047_feature_free_cast.sql  -  the spells a feature chose cost no slot
--
-- Spell Mastery casts its two chosen spells at will; Signature Spells and
-- Mystic Arcanum cast theirs without a slot once per rest. The flag lives on
-- the feature, and the sheet matches it to the character's feature-choice pick
-- so the spell's action costs nothing. The once-per-rest use is a note until a
-- per-spell counter exists.
-- =====================================================================

ALTER TABLE feature ADD COLUMN free_cast TEXT
  CHECK (free_cast IS NULL OR free_cast IN ('at_will', 'short_rest', 'long_rest'));

PRAGMA user_version = 47;