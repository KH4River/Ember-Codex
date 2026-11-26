-- =====================================================================
-- 003_creation_proficiencies.sql  -  grants, pools and choice counts
--
-- A class's class_skill/class_tool rows are FIXED grants. A choice is a
-- pool plus a count, so the app can say "choose 2 of these" instead of
-- letting the player tick anything. Backgrounds grant fixed skills and
-- tools (Acolyte: Insight, Religion, Calligrapher's Supplies).
--
-- content -> content is ON DELETE CASCADE; nothing here points at a
-- character, so removing a pack still cannot destroy player data.
-- =====================================================================

CREATE TABLE background_skill (
  background_id INTEGER NOT NULL REFERENCES background (id) ON DELETE CASCADE,
  skill_id      INTEGER NOT NULL REFERENCES skill (id) ON DELETE CASCADE,
  PRIMARY KEY (background_id, skill_id)
) STRICT;

CREATE TABLE background_tool (
  background_id INTEGER NOT NULL REFERENCES background (id) ON DELETE CASCADE,
  tool_id       INTEGER NOT NULL REFERENCES tool (id) ON DELETE CASCADE,
  PRIMARY KEY (background_id, tool_id)
) STRICT;

-- The pool a class offers, separate from class_skill, which stays a fixed
-- grant. The rule row carries the number the player must choose.
CREATE TABLE class_skill_choice (
  class_id INTEGER NOT NULL REFERENCES class (id) ON DELETE CASCADE,
  skill_id INTEGER NOT NULL REFERENCES skill (id) ON DELETE CASCADE,
  PRIMARY KEY (class_id, skill_id)
) STRICT;

CREATE TABLE class_skill_choice_rule (
  class_id INTEGER PRIMARY KEY REFERENCES class (id) ON DELETE CASCADE,
  choose    INTEGER NOT NULL CHECK (choose > 0)
) STRICT;

CREATE TABLE class_tool_choice (
  class_id INTEGER NOT NULL REFERENCES class (id) ON DELETE CASCADE,
  tool_id  INTEGER NOT NULL REFERENCES tool (id) ON DELETE CASCADE,
  PRIMARY KEY (class_id, tool_id)
) STRICT;

CREATE TABLE class_tool_choice_rule (
  class_id INTEGER PRIMARY KEY REFERENCES class (id) ON DELETE CASCADE,
  choose    INTEGER NOT NULL CHECK (choose > 0)
) STRICT;

PRAGMA user_version = 3;