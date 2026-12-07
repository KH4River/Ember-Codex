-- =====================================================================
-- 057_feat_choices.sql  -  a feat can declare the picks it opens
--
-- feature_choice is owned by a feature. A feat was different: it could carry
-- effects and prerequisites but no pick, which is why the +1 of the 46 "choose
-- an ability" feats and Ritual Caster's ritual list had nowhere to go.
--
-- The feat tables mirror the feature ones rather than adding a second owner
-- column to feature_choice. That table is the parent of three children, and
-- the migration runner applies a file inside one transaction with foreign
-- keys on; rebuilding the parent would need deferred checks in both the
-- runner and the verifier. A separate owner leaves every existing character
-- row untouched.
--
-- ability_bonus is the amount an `ability` pick raises the score. count_basis
-- lets a choice count by the proficiency bonus instead of a level table, and
-- ritual_only narrows a spell pool to the ritual descriptor.
-- =====================================================================

CREATE TABLE feat_choice (
  id              INTEGER PRIMARY KEY,
  feat_id         INTEGER NOT NULL REFERENCES feat (id) ON DELETE CASCADE,
  choice_key      TEXT    NOT NULL,
  kind            TEXT    NOT NULL REFERENCES feature_choice_kind (code),
  choose          INTEGER NOT NULL DEFAULT 1 CHECK (choose > 0),
  ability_bonus   INTEGER CHECK (ability_bonus IS NULL OR ability_bonus BETWEEN 1 AND 2),
  ability_max     INTEGER CHECK (ability_max IS NULL OR ability_max BETWEEN 1 AND 30),
  count_basis     TEXT    NOT NULL DEFAULT 'level'
                  CHECK (count_basis IN ('level', 'proficiency')),
  ritual_only     INTEGER NOT NULL DEFAULT 0 CHECK (ritual_only IN (0, 1)),
  pool_kind       TEXT    CHECK (pool_kind IS NULL OR pool_kind IN ('class_spell', 'spellbook')),
  pool_any_class  INTEGER NOT NULL DEFAULT 0 CHECK (pool_any_class IN (0, 1)),
  min_spell_level INTEGER CHECK (min_spell_level IS NULL OR min_spell_level BETWEEN 0 AND 9),
  max_spell_level INTEGER CHECK (max_spell_level IS NULL OR max_spell_level BETWEEN 0 AND 9),
  UNIQUE (feat_id, choice_key)
) STRICT;

CREATE TABLE feat_choice_option (
  choice_id         INTEGER NOT NULL REFERENCES feat_choice (id) ON DELETE CASCADE,
  option_no         INTEGER NOT NULL CHECK (option_no > 0),
  skill_id          INTEGER REFERENCES skill (id) ON DELETE CASCADE,
  tool_id           INTEGER REFERENCES tool (id) ON DELETE CASCADE,
  language_id       INTEGER REFERENCES language (id) ON DELETE CASCADE,
  feat_id           INTEGER REFERENCES feat (id) ON DELETE CASCADE,
  spell_id          INTEGER REFERENCES spell (id) ON DELETE CASCADE,
  ability_id        INTEGER REFERENCES ability (id),
  option_feature_id INTEGER REFERENCES feature (id) ON DELETE CASCADE,
  invocation_id     INTEGER REFERENCES invocation (id) ON DELETE CASCADE,
  metamagic_id      INTEGER REFERENCES metamagic (id) ON DELETE CASCADE,
  option_text       TEXT,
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
    + (metamagic_id IS NOT NULL)
    + (option_text IS NOT NULL) = 1
  )
) STRICT;

CREATE TABLE feat_choice_count (
  choice_id INTEGER NOT NULL REFERENCES feat_choice (id) ON DELETE CASCADE,
  level     INTEGER NOT NULL CHECK (level BETWEEN 1 AND 20),
  count     INTEGER NOT NULL CHECK (count >= 0),
  PRIMARY KEY (choice_id, level)
) STRICT;

-- picked_feat_id, not feat_id: the owner column already carries the feat whose
-- benefit was answered.
CREATE TABLE character_feat_choice (
  character_id      INTEGER NOT NULL REFERENCES player_character (id) ON DELETE CASCADE,
  feat_id           INTEGER NOT NULL REFERENCES feat (id) ON DELETE RESTRICT,
  choice_key        TEXT    NOT NULL,
  pick_no           INTEGER NOT NULL CHECK (pick_no > 0),
  skill_id          INTEGER REFERENCES skill (id) ON DELETE RESTRICT,
  tool_id           INTEGER REFERENCES tool (id) ON DELETE RESTRICT,
  language_id       INTEGER REFERENCES language (id) ON DELETE RESTRICT,
  picked_feat_id    INTEGER REFERENCES feat (id) ON DELETE RESTRICT,
  spell_id          INTEGER REFERENCES spell (id) ON DELETE RESTRICT,
  ability_id        INTEGER REFERENCES ability (id),
  option_feature_id INTEGER REFERENCES feature (id) ON DELETE RESTRICT,
  invocation_id     INTEGER REFERENCES invocation (id) ON DELETE RESTRICT,
  value_text        TEXT,
  PRIMARY KEY (character_id, feat_id, choice_key, pick_no),
  FOREIGN KEY (feat_id, choice_key) REFERENCES feat_choice (feat_id, choice_key),
  CHECK (
      (skill_id IS NOT NULL)
    + (tool_id IS NOT NULL)
    + (language_id IS NOT NULL)
    + (picked_feat_id IS NOT NULL)
    + (spell_id IS NOT NULL)
    + (ability_id IS NOT NULL)
    + (option_feature_id IS NOT NULL)
    + (invocation_id IS NOT NULL)
    + (value_text IS NOT NULL) = 1
  )
) STRICT;

-- The same three rules on a feature choice, so the pack format means one thing
-- whichever owner declares it. ADD COLUMN cannot weaken the existing CHECKs.
ALTER TABLE feature_choice ADD COLUMN ability_bonus INTEGER
  CHECK (ability_bonus IS NULL OR ability_bonus BETWEEN 1 AND 2);

ALTER TABLE feature_choice ADD COLUMN ability_max INTEGER
  CHECK (ability_max IS NULL OR ability_max BETWEEN 1 AND 30);

ALTER TABLE feature_choice ADD COLUMN count_basis TEXT NOT NULL DEFAULT 'level'
  CHECK (count_basis IN ('level', 'proficiency'));

ALTER TABLE feature_choice ADD COLUMN ritual_only INTEGER NOT NULL DEFAULT 0
  CHECK (ritual_only IN (0, 1));

PRAGMA user_version = 57;