-- =====================================================================
-- 038_roll_modifier_limit.sql  -  a rider that fires once per turn or rest
--
-- Sneak Attack, Radiant Strikes and Elemental Fury say "once on each of your
-- turns"; a pack could also write a rider that returns on a rest. The sheet
-- keeps the spent ids and resets them at the matching boundary. `none` is the
-- default, so every existing row keeps firing on every matching roll.
-- =====================================================================

ALTER TABLE effect_roll_modifier ADD COLUMN limit_kind TEXT NOT NULL DEFAULT 'none'
  CHECK (limit_kind IN ('none', 'turn', 'rest'));

PRAGMA user_version = 38;