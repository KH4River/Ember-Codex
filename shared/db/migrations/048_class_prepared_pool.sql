-- =====================================================================
-- 048_class_prepared_pool.sql  -  a class prepares from another class's list
--
-- The 2024 Bard's Magical Secrets widens the prepared-spell pool to the Bard,
-- Cleric, Druid and Wizard lists from level 10. The Bard's own list is already
-- there; this table adds the other classes from the level the rule starts. It
-- is a rule on the prepared step, not a separate feature choice.
-- =====================================================================

CREATE TABLE class_prepared_pool (
  class_id      INTEGER NOT NULL REFERENCES class (id) ON DELETE CASCADE,
  class_level   INTEGER NOT NULL CHECK (class_level BETWEEN 1 AND 20),
  pool_class_id INTEGER NOT NULL REFERENCES class (id) ON DELETE CASCADE,
  PRIMARY KEY (class_id, class_level, pool_class_id),
  CHECK (class_id <> pool_class_id)
) STRICT;

PRAGMA user_version = 48;