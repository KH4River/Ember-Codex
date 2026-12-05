-- =====================================================================
-- 039_class_martial_die.sql  -  a class can replace the unarmed damage die
--
-- The Monk's Martial Arts die is d6 at 1, d8 at 5, d10 at 11 and d12 at 17,
-- read from the class table. The unarmed strike asks every owned class for its
-- die and takes the best, so a Monk dip changes the action with no code name.
-- =====================================================================

CREATE TABLE class_martial_die (
  class_id    INTEGER NOT NULL REFERENCES class (id) ON DELETE CASCADE,
  class_level INTEGER NOT NULL CHECK (class_level BETWEEN 1 AND 20),
  die_sides   INTEGER NOT NULL CHECK (die_sides IN (4, 6, 8, 10, 12)),
  PRIMARY KEY (class_id, class_level)
) STRICT;

PRAGMA user_version = 39;