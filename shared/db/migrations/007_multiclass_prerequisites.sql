-- =====================================================================
-- 007_multiclass_prerequisites.sql  -  the ability gate on a class
--
-- 2024 multiclassing asks for 13 in the primary ability of every class
-- the character has. A primary ability is sometimes a choice rather than
-- a fixed score -- the Fighter's is "Strength or Dexterity" -- so a
-- requirement is a GROUP: one row per acceptable ability, plus the
-- number of those the player must meet.
--
-- The group rule and the alternatives are separate tables because a
-- CHECK cannot count rows in another table. The importer writes both and
-- the creation page reads them back with the class.
-- =====================================================================

CREATE TABLE class_multiclass_prereq_rule (
  class_id INTEGER NOT NULL REFERENCES class (id) ON DELETE CASCADE,
  group_no INTEGER NOT NULL CHECK (group_no > 0),
  choose   INTEGER NOT NULL CHECK (choose > 0),
  PRIMARY KEY (class_id, group_no)
) STRICT;

CREATE TABLE class_multiclass_prereq (
  class_id   INTEGER NOT NULL,
  group_no   INTEGER NOT NULL,
  ability_id INTEGER NOT NULL REFERENCES ability (id),
  min_score  INTEGER NOT NULL CHECK (min_score BETWEEN 1 AND 20),
  PRIMARY KEY (class_id, group_no, ability_id),
  FOREIGN KEY (class_id, group_no)
    REFERENCES class_multiclass_prereq_rule (class_id, group_no) ON DELETE CASCADE
) STRICT;

PRAGMA user_version = 7;