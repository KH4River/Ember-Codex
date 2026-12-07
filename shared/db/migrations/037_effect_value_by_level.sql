-- =====================================================================
-- 037_effect_value_by_level.sql  -  a value that grows with its owner
--
-- Rage damage is +2 at 1, +3 at 9 and +4 at 16; Unarmored Movement is +10,
-- +15, +20, +25, +30. The base row keeps the value at level 1 and this table
-- carries the breakpoints, so the sheet picks the highest row the owner
-- reached. The owner is the class that grants the effect, not the character's
-- total level, so a multiclass character does not over-scale.
-- =====================================================================

CREATE TABLE effect_roll_modifier_by_level (
  modifier_id INTEGER NOT NULL REFERENCES effect_roll_modifier (id) ON DELETE CASCADE,
  owner_level INTEGER NOT NULL CHECK (owner_level BETWEEN 1 AND 20),
  amount      INTEGER,
  dice        TEXT,
  PRIMARY KEY (modifier_id, owner_level),
  CHECK (amount IS NOT NULL OR dice IS NOT NULL)
) STRICT;

CREATE TABLE effect_speed_by_level (
  effect_id   INTEGER NOT NULL REFERENCES effect (id) ON DELETE CASCADE,
  owner_level INTEGER NOT NULL CHECK (owner_level BETWEEN 1 AND 20),
  speed_delta INTEGER NOT NULL,
  PRIMARY KEY (effect_id, owner_level)
) STRICT;

PRAGMA user_version = 37;