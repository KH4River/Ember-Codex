-- =====================================================================
-- 049_metamagic.sql  -  a metamagic option, its point cost and the choice
--
-- The Sorcerer knows a number of options and spends Sorcery Points on one
-- when a spell is cast. The option is pack content with a cost and the pool
-- it spends; a feature choice names the options it offers. The option table
-- gains a `metamagic_id` because its CHECK is a closed sum, so the table is
-- rebuilt rather than left with an unconstrained escape hatch.
-- =====================================================================

CREATE TABLE metamagic (
  id          INTEGER PRIMARY KEY,
  source_id   INTEGER NOT NULL REFERENCES source (id) ON DELETE CASCADE,
  slug        TEXT    NOT NULL,
  name        TEXT    NOT NULL,
  description TEXT,
  cost        INTEGER NOT NULL CHECK (cost >= 0),
  resource_id INTEGER REFERENCES resource (id) ON DELETE SET NULL,
  UNIQUE (source_id, slug)
) STRICT;

CREATE TABLE feature_choice_option_new (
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
  metamagic_id     INTEGER REFERENCES metamagic (id) ON DELETE CASCADE,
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
    + (metamagic_id IS NOT NULL)
    + (option_text IS NOT NULL) = 1
  )
) STRICT;

INSERT INTO feature_choice_option_new
  (choice_id, option_no, skill_id, tool_id, language_id, feat_id, spell_id,
   ability_id, option_feature_id, invocation_id, option_text)
SELECT choice_id, option_no, skill_id, tool_id, language_id, feat_id, spell_id,
       ability_id, option_feature_id, invocation_id, option_text
  FROM feature_choice_option;

DROP TABLE feature_choice_option;
ALTER TABLE feature_choice_option_new RENAME TO feature_choice_option;

PRAGMA user_version = 49;