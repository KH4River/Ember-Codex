-- =====================================================================
-- 051_metamagic_effect.sql  -  what a Metamagic option does to a cast
--
-- The option changes one thing about the spell: its activation, the attack's
-- advantage, the damage type, the range, the duration or the components. The
-- shape is one JSON object rather than six mostly-null columns, and `json_valid`
-- keeps a malformed effect from reaching the sheet. Options with no modelled
-- change carry a note in the same object.
-- =====================================================================

ALTER TABLE metamagic ADD COLUMN effect_json TEXT
  CHECK (effect_json IS NULL OR json_valid(effect_json));

PRAGMA user_version = 51;