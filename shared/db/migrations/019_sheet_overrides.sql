-- =====================================================================
-- 019_sheet_overrides.sql  -  manual AC and speed
--
-- A homebrew formula the derivation cannot express is overridden by hand. NULL
-- means "use the derived value". The sheet shows the computed value next to
-- the field, so the source is never hidden.
-- =====================================================================

ALTER TABLE character_rule_preference ADD COLUMN armour_class_override INTEGER
  CHECK (armour_class_override IS NULL OR armour_class_override >= 0);

ALTER TABLE character_rule_preference ADD COLUMN speed_override INTEGER
  CHECK (speed_override IS NULL OR speed_override >= 0);

PRAGMA user_version = 19;