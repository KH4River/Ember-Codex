-- =====================================================================
-- 069_multiclass_proficiencies.sql  -  what a class gives when it is added
--
-- A class taken after the first grants only part of its starting
-- proficiencies. The traits row says the class states that part, so a class
-- that gives nothing more than its Hit Die differs from one that says
-- nothing and keeps granting everything.
-- =====================================================================

CREATE TABLE class_multiclass_traits (
  class_id INTEGER PRIMARY KEY REFERENCES class (id) ON DELETE CASCADE
) STRICT;

CREATE TABLE class_multiclass_skill_choice (
  class_id INTEGER NOT NULL REFERENCES class_multiclass_traits (class_id) ON DELETE CASCADE,
  skill_id INTEGER NOT NULL REFERENCES skill (id) ON DELETE CASCADE,
  PRIMARY KEY (class_id, skill_id)
) STRICT;

CREATE TABLE class_multiclass_skill_choice_rule (
  class_id INTEGER PRIMARY KEY REFERENCES class_multiclass_traits (class_id) ON DELETE CASCADE,
  choose   INTEGER NOT NULL CHECK (choose > 0)
) STRICT;

CREATE TABLE class_multiclass_tool_choice (
  class_id INTEGER NOT NULL REFERENCES class_multiclass_traits (class_id) ON DELETE CASCADE,
  tool_id  INTEGER NOT NULL REFERENCES tool (id) ON DELETE CASCADE,
  PRIMARY KEY (class_id, tool_id)
) STRICT;

CREATE TABLE class_multiclass_tool_choice_rule (
  class_id INTEGER PRIMARY KEY REFERENCES class_multiclass_traits (class_id) ON DELETE CASCADE,
  choose   INTEGER NOT NULL CHECK (choose > 0)
) STRICT;

CREATE TABLE class_multiclass_tool (
  class_id INTEGER NOT NULL REFERENCES class_multiclass_traits (class_id) ON DELETE CASCADE,
  tool_id  INTEGER NOT NULL REFERENCES tool (id) ON DELETE CASCADE,
  PRIMARY KEY (class_id, tool_id)
) STRICT;

CREATE TABLE class_multiclass_armour_type (
  class_id    INTEGER NOT NULL REFERENCES class_multiclass_traits (class_id) ON DELETE CASCADE,
  armour_type TEXT    NOT NULL CHECK (armour_type IN ('light', 'medium', 'heavy', 'shield')),
  PRIMARY KEY (class_id, armour_type)
) STRICT;

CREATE TABLE class_multiclass_weapon_category (
  class_id    INTEGER NOT NULL REFERENCES class_multiclass_traits (class_id) ON DELETE CASCADE,
  category_id INTEGER NOT NULL REFERENCES weapon_category (id) ON DELETE CASCADE,
  PRIMARY KEY (class_id, category_id)
) STRICT;

PRAGMA user_version = 69;