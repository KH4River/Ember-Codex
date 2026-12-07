-- =====================================================================
-- 030_weapon_range.sql  -  a weapon's two ranges
--
-- The weapon row carried `thrown_range`, one number that could not hold the
-- 20/60 a thrown dagger prints, and the action table names a range on every
-- row. A melee weapon's reach and a ranged weapon's normal/long pair are the
-- same two numbers, so `range_normal`/`range_long` join
-- `thrown_range`/`thrown_range_long` as columns rather than a table.
--
-- `range_normal` is the reach or normal range in feet; `range_long` is the
-- second number only some ranged weapons have, and NULL means there is none.
-- The thrown pair has the same shape. All four are nullable because a pack may
-- declare no range; a row without one is a gap the view shows rather than a
-- value the app invents.
-- =====================================================================

ALTER TABLE weapon ADD COLUMN range_normal INTEGER
  CHECK (range_normal IS NULL OR range_normal > 0);
ALTER TABLE weapon ADD COLUMN range_long INTEGER
  CHECK (range_long IS NULL OR range_long > 0);
ALTER TABLE weapon ADD COLUMN thrown_range_long INTEGER
  CHECK (thrown_range_long IS NULL OR thrown_range_long > 0);

PRAGMA user_version = 30;