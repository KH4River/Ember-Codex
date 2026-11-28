-- =====================================================================
-- 010_feature_choices.sql  -  one generic mechanism for feature-granted
-- choices
--
-- class_grant_slot models a class-level mechanic with a feat or an item
-- payload. It cannot express "choose a skill", "choose a language", "choose
-- one of two named orders" or "choose an Eldritch Invocation". This migration
-- adds a second, generic mechanism: a feature declares a choice, an option
-- pool holds the rows, and the character stores its picks.
--
-- The character tables stay projections for the sheet. The choice row proves
-- which feature granted a proficiency. The projection is what the sheet
-- already reads.
-- =====================================================================

CREATE TABLE feature_choice_kind (
  code        TEXT PRIMARY KEY,
  description TEXT NOT NULL
) STRICT;

INSERT INTO feature_choice_kind (code, description) VALUES
  ('skill',           'A skill proficiency'),
  ('skill_expertise', 'Expertise in a proficient skill'),
  ('tool',            'A tool proficiency'),
  ('language',        'A language'),
  ('origin_feat',     'An Origin feat'),
  ('ability',         'One ability from a pool'),
  ('spell',           'A spell from a list'),
  ('spellbook',       'A spell added to a spellbook'),
  ('feature_option',  'One named option of a feature'),
  ('invocation',      'An Eldritch Invocation');

CREATE TABLE feature_choice (
  id         INTEGER PRIMARY KEY,
  feature_id INTEGER NOT NULL REFERENCES feature (id) ON DELETE CASCADE,
  choice_key TEXT    NOT NULL,
  kind       TEXT    NOT NULL REFERENCES feature_choice_kind (code),
  choose     INTEGER NOT NULL DEFAULT 1 CHECK (choose > 0),
  UNIQUE (feature_id, choice_key)
) STRICT;

-- The base invocation row is here so the choice frame can point at it. The
-- prerequisites, effects and character link arrive in migration 011.
CREATE TABLE invocation (
  id          INTEGER PRIMARY KEY,
  source_id   INTEGER NOT NULL REFERENCES source (id) ON DELETE CASCADE,
  slug        TEXT    NOT NULL,
  name        TEXT    NOT NULL,
  description TEXT    NOT NULL,
  min_level   INTEGER NOT NULL DEFAULT 1 CHECK (min_level BETWEEN 1 AND 20),
  repeatable  INTEGER NOT NULL DEFAULT 0 CHECK (repeatable IN (0, 1)),
  UNIQUE (source_id, slug)
) STRICT;

-- Level is the owner's level: the class level for a class feature, the
-- character level for a species or background feature. Counts are the total
-- at that level, not an increment, the same rule as class_cantrip_count.
CREATE TABLE feature_choice_count (
  choice_id INTEGER NOT NULL REFERENCES feature_choice (id) ON DELETE CASCADE,
  level     INTEGER NOT NULL CHECK (level BETWEEN 1 AND 20),
  count     INTEGER NOT NULL CHECK (count >= 0),
  PRIMARY KEY (choice_id, level)
) STRICT;

CREATE TABLE feature_choice_option (
  choice_id        INTEGER NOT NULL REFERENCES feature_choice (id) ON DELETE CASCADE,
  option_no        INTEGER NOT NULL CHECK (option_no > 0),
  skill_id         INTEGER REFERENCES skill (id) ON DELETE CASCADE,
  tool_id          INTEGER REFERENCES tool (id) ON DELETE CASCADE,
  language_id      INTEGER REFERENCES language (id) ON DELETE CASCADE,
  feat_id          INTEGER REFERENCES feat (id) ON DELETE CASCADE,
  spell_id         INTEGER REFERENCES spell (id) ON DELETE CASCADE,
  ability_id       INTEGER REFERENCES ability (id),
  option_feature_id INTEGER REFERENCES feature (id) ON DELETE CASCADE,
  invocation_id    INTEGER REFERENCES invocation (id) ON DELETE CASCADE,
  -- Escape hatch for a choice kind this version does not know. The pack keeps
  -- its option label and the UI shows it read-only instead of dropping the pack.
  option_text      TEXT,
  PRIMARY KEY (choice_id, option_no),
  CHECK (
      (skill_id IS NOT NULL)
    + (tool_id IS NOT NULL)
    + (language_id IS NOT NULL)
    + (feat_id IS NOT NULL)
    + (spell_id IS NOT NULL)
    + (ability_id IS NOT NULL)
    + (option_feature_id IS NOT NULL)
    + (invocation_id IS NOT NULL)
    + (option_text IS NOT NULL) = 1
  )
) STRICT;

-- A named option is a child feature with the same owner.
ALTER TABLE feature ADD COLUMN parent_feature_id INTEGER
  REFERENCES feature (id) ON DELETE CASCADE;

CREATE TABLE feature_armour_type (
  feature_id  INTEGER NOT NULL REFERENCES feature (id) ON DELETE CASCADE,
  armour_type TEXT    NOT NULL
    CHECK (armour_type IN ('light', 'medium', 'heavy', 'shield')),
  PRIMARY KEY (feature_id, armour_type)
) STRICT;

CREATE TABLE feature_weapon_category (
  feature_id INTEGER NOT NULL REFERENCES feature (id) ON DELETE CASCADE,
  category   TEXT    NOT NULL
    CHECK (category IN ('simple_melee', 'simple_ranged', 'martial_melee', 'martial_ranged')),
  PRIMARY KEY (feature_id, category)
) STRICT;

-- Backgrounds have a proficiency choice too (Soldier: one Gaming Set).
CREATE TABLE background_tool_choice_rule (
  background_id INTEGER PRIMARY KEY REFERENCES background (id) ON DELETE CASCADE,
  choose        INTEGER NOT NULL CHECK (choose > 0)
) STRICT;

CREATE TABLE background_tool_choice (
  background_id INTEGER NOT NULL REFERENCES background (id) ON DELETE CASCADE,
  tool_id       INTEGER NOT NULL REFERENCES tool (id) ON DELETE CASCADE,
  PRIMARY KEY (background_id, tool_id)
) STRICT;

-- Character state. Exactly one payload per pick.
CREATE TABLE character_feature_choice (
  character_id      INTEGER NOT NULL REFERENCES player_character (id) ON DELETE CASCADE,
  feature_id        INTEGER NOT NULL REFERENCES feature (id) ON DELETE RESTRICT,
  choice_key        TEXT    NOT NULL,
  pick_no           INTEGER NOT NULL CHECK (pick_no > 0),
  skill_id          INTEGER REFERENCES skill (id) ON DELETE RESTRICT,
  tool_id           INTEGER REFERENCES tool (id) ON DELETE RESTRICT,
  language_id       INTEGER REFERENCES language (id) ON DELETE RESTRICT,
  feat_id           INTEGER REFERENCES feat (id) ON DELETE RESTRICT,
  spell_id          INTEGER REFERENCES spell (id) ON DELETE RESTRICT,
  ability_id        INTEGER REFERENCES ability (id),
  option_feature_id INTEGER REFERENCES feature (id) ON DELETE RESTRICT,
  invocation_id     INTEGER REFERENCES invocation (id) ON DELETE RESTRICT,
  -- A pick for an unknown kind. Preserved verbatim and shown read-only, never
  -- validated against a pool this version cannot read.
  value_text        TEXT,
  PRIMARY KEY (character_id, feature_id, choice_key, pick_no),
  FOREIGN KEY (feature_id, choice_key)
    REFERENCES feature_choice (feature_id, choice_key),
  CHECK (
      (skill_id IS NOT NULL)
    + (tool_id IS NOT NULL)
    + (language_id IS NOT NULL)
    + (feat_id IS NOT NULL)
    + (spell_id IS NOT NULL)
    + (ability_id IS NOT NULL)
    + (option_feature_id IS NOT NULL)
    + (invocation_id IS NOT NULL)
    + (value_text IS NOT NULL) = 1
  )
) STRICT;

ALTER TABLE character_skill ADD COLUMN is_expertise INTEGER NOT NULL DEFAULT 0
  CHECK (is_expertise IN (0, 1));

-- Off by default: the app preserves incomplete rules and warns. A player who
-- wants a rules-clean character turns this on and the same findings block save.
ALTER TABLE character_rule_preference ADD COLUMN strict_rules
  INTEGER NOT NULL DEFAULT 0 CHECK (strict_rules IN (0, 1));

PRAGMA user_version = 10;