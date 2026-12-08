-- =====================================================================
-- 063_effect_speed_shapes.sql  -  a doubled speed and a fixed speed
--
-- A speed row could only add to the creature's Speed. Haste doubles it, and
-- Fly gives a mode with a number of its own. `multiplier` is read on walk,
-- where every other mode starts from. `fixed_speed` replaces the sum for its
-- own mode.
-- =====================================================================

ALTER TABLE effect_speed
  ADD COLUMN multiplier INTEGER NOT NULL DEFAULT 1 CHECK (multiplier >= 1);

ALTER TABLE effect_speed
  ADD COLUMN fixed_speed INTEGER CHECK (fixed_speed IS NULL OR fixed_speed >= 0);

PRAGMA user_version = 63;