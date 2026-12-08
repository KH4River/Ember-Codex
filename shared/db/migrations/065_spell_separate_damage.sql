-- =====================================================================
-- 065_spell_separate_damage.sql  -  damage a spell deals apart from its cast
--
-- A wall deals one damage when it appears and another to whoever crosses it
-- later. The second is rolled on its own, by hand, so it must not be added to
-- the cast.
-- =====================================================================

ALTER TABLE spell_damage ADD COLUMN separate INTEGER NOT NULL DEFAULT 0
  CHECK (separate IN (0, 1));

ALTER TABLE spell_scaling ADD COLUMN separate INTEGER NOT NULL DEFAULT 0
  CHECK (separate IN (0, 1));

PRAGMA user_version = 65;