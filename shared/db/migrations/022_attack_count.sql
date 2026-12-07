-- =====================================================================
-- 022_attack_count.sql  -  how many attacks the Attack action grants
--
-- Extra Attack is a class table, not a rule the app names. A Fighter gets a
-- second attack at level 5 and a third at 11, a Monk at 5, a homebrew class
-- prints its own breakpoints. The rows are per class level, and extra attacks
-- do not stack across classes: the reader takes the highest single-class value
-- so a Fighter 5 / Barbarian 5 still attacks twice.
-- =====================================================================

CREATE TABLE class_attack_count (
  class_id    INTEGER NOT NULL REFERENCES class (id) ON DELETE CASCADE,
  class_level INTEGER NOT NULL CHECK (class_level BETWEEN 1 AND 20),
  attacks     INTEGER NOT NULL CHECK (attacks >= 1),
  PRIMARY KEY (class_id, class_level)
) STRICT;

PRAGMA user_version = 22;