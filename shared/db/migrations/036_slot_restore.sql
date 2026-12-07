-- =====================================================================
-- 036_slot_restore.sql  -  an action that gives spell slots back
--
-- Arcane Recovery and Natural Recovery recover a budget of slot levels on a
-- short rest; Magical Cunning recovers half the Pact pool. The budget is
-- content, not a number the player types, and a slot level cap keeps the
-- Wizard's "none of the slots can be level 6 or higher" a column.
-- =====================================================================

CREATE TABLE ability_action_slot_restore (
  action_id       INTEGER PRIMARY KEY REFERENCES ability_action (id) ON DELETE CASCADE,
  pool            TEXT    NOT NULL CHECK (pool IN ('spellcasting', 'pact')),
  budget_kind     TEXT    NOT NULL CHECK (budget_kind IN ('half_level', 'half_max', 'all')),
  budget_class_id INTEGER REFERENCES class (id) ON DELETE CASCADE,
  budget_rounding TEXT    NOT NULL DEFAULT 'down'
    CHECK (budget_rounding IN ('down', 'up')),
  max_slot_level  INTEGER CHECK (max_slot_level IS NULL OR max_slot_level BETWEEN 1 AND 9),
  CHECK (budget_kind <> 'half_level' OR budget_class_id IS NOT NULL)
) STRICT;

PRAGMA user_version = 36;