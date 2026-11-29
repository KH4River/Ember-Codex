-- =====================================================================
-- 021_resource_max_by_level.sql  -  a resource's uses as the table prints them
--
-- The max-term vocabulary can sum a level, an ability modifier, a proficiency
-- bonus and a constant. It cannot express the SRD's uses columns, which change
-- at breakpoints: Second Wind is 2 at Fighter 1, 3 at 4 and 4 at 10. Storing
-- the table keeps the number in content instead of asking the player to type a
-- total the book already prints.
--
-- A class or subclass owner reads the class level; a species or background
-- owner reads the character level. A resource with no table rows is summed from
-- resource_max_term as before.
--
-- max_minimum is the floor after either calculation. Bardic Inspiration is
-- "a number of times equal to your Charisma modifier (minimum of once)".
-- =====================================================================

CREATE TABLE resource_max_by_level (
  resource_id INTEGER NOT NULL REFERENCES resource (id) ON DELETE CASCADE,
  class_level INTEGER NOT NULL CHECK (class_level BETWEEN 1 AND 20),
  max_uses    INTEGER NOT NULL CHECK (max_uses >= 0),
  PRIMARY KEY (resource_id, class_level)
) STRICT;

ALTER TABLE resource ADD COLUMN max_minimum INTEGER
  CHECK (max_minimum IS NULL OR max_minimum >= 0);

PRAGMA user_version = 21;