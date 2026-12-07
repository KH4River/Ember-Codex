-- =====================================================================
-- 055_armour_class_heavy_gate.sql  -  an AC bonus that allows light armour
--
-- Bladesong works in light armour but not in medium or heavy armour, and
-- neither does it work with a shield. `requires_no_armour` was too blunt:
-- it turns the bonus off for light armour as well.
-- =====================================================================

ALTER TABLE effect_armour_class
  ADD COLUMN requires_no_heavy_armour INTEGER NOT NULL DEFAULT 0
  CHECK (requires_no_heavy_armour IN (0, 1));

PRAGMA user_version = 55;