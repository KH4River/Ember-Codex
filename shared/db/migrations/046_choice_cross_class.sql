-- =====================================================================
-- 046_choice_cross_class.sql  -  a spell choice can cross class lists
--
-- The 2024 Bard's Magical Secrets widens the prepared-spell pool, and a
-- homebrew class may want the same shape. `pool_kind` is a CHECK, and SQLite
-- cannot add a value to it in place, so the flag is its own column rather than a
-- rebuild of a table characters already reference.
-- =====================================================================

ALTER TABLE feature_choice ADD COLUMN pool_any_class INTEGER NOT NULL DEFAULT 0
  CHECK (pool_any_class IN (0, 1));

PRAGMA user_version = 46;