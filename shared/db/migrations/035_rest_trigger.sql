-- =====================================================================
-- 035_rest_trigger.sql  -  a feature can fire at a rest boundary
--
-- A resource recovery can be a term sum, not only a fixed amount:
-- Sorcerous Restoration is half the Sorcerer level. A feature action can run
-- on a rest rather than on the player's turn, and its own uses use the same
-- generation counters a resource uses, so "once per long rest" is a counter
-- and not a boolean the player remembers.
-- =====================================================================

CREATE TABLE resource_recovery_term (
  resource_id INTEGER NOT NULL REFERENCES resource (id) ON DELETE CASCADE,
  event       TEXT    NOT NULL CHECK (event IN
    ('short_rest', 'long_rest', 'turn_start', 'initiative', 'manual')),
  term_no     INTEGER NOT NULL CHECK (term_no > 0),
  kind        TEXT    NOT NULL CHECK (kind IN
    ('constant', 'class_level', 'character_level', 'ability_modifier',
     'proficiency_bonus', 'half_level')),
  amount      INTEGER,
  multiplier  INTEGER NOT NULL DEFAULT 1,
  ability_id  INTEGER REFERENCES ability (id),
  class_id    INTEGER REFERENCES class (id) ON DELETE CASCADE,
  note        TEXT,
  PRIMARY KEY (resource_id, event, term_no),
  CHECK (kind <> 'constant' OR amount IS NOT NULL),
  CHECK (kind <> 'ability_modifier' OR ability_id IS NOT NULL)
) STRICT;

ALTER TABLE ability_action ADD COLUMN trigger TEXT
  CHECK (trigger IS NULL OR trigger IN ('short_rest', 'long_rest', 'initiative'));

ALTER TABLE ability_action ADD COLUMN once_per TEXT
  CHECK (once_per IS NULL OR once_per IN ('short_rest', 'long_rest'));

-- A step's amount can be a term too: Second Wind is 1d10 plus the Fighter
-- level, Sorcerous Restoration is half the Sorcerer level.
ALTER TABLE ability_action_step ADD COLUMN amount_kind TEXT
  CHECK (amount_kind IS NULL OR amount_kind IN
    ('constant', 'class_level', 'character_level', 'half_level',
     'ability_modifier', 'proficiency_bonus'));
ALTER TABLE ability_action_step ADD COLUMN amount_ability_id INTEGER REFERENCES ability (id);
ALTER TABLE ability_action_step ADD COLUMN amount_class_id INTEGER REFERENCES class (id) ON DELETE CASCADE;

CREATE TABLE character_action_use (
  character_id INTEGER NOT NULL REFERENCES player_character (id) ON DELETE CASCADE,
  action_id    INTEGER NOT NULL REFERENCES ability_action (id) ON DELETE CASCADE,
  short_rest_generation INTEGER NOT NULL DEFAULT 0,
  long_rest_generation  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (character_id, action_id)
) STRICT;

PRAGMA user_version = 35;