-- =====================================================================
-- 053_duration_amount_by_level.sql  -  a duration that grows with level
--
-- Rage lasts 1 minute, and 10 minutes from Barbarian level 15. The base
-- row stays in `duration.amount`; this table adds the breakpoints, and the
-- sheet picks the highest one at or below the owner's level.
-- =====================================================================

CREATE TABLE duration_amount_by_level (
  duration_id INTEGER NOT NULL REFERENCES duration (id) ON DELETE CASCADE,
  owner_level INTEGER NOT NULL CHECK (owner_level BETWEEN 1 AND 20),
  amount      INTEGER NOT NULL CHECK (amount >= 0),
  PRIMARY KEY (duration_id, owner_level)
) STRICT;

PRAGMA user_version = 53;