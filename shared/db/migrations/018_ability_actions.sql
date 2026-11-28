-- =====================================================================
-- 018_ability_actions.sql  -  a button with costs and steps
--
-- An action belongs to a feature, spell or item. It declares what the player
-- spends and what to roll; it never decides whether a target is in range or
-- whether an attack hits.
-- =====================================================================

CREATE TABLE duration (
  id            INTEGER PRIMARY KEY,
  source_id     INTEGER NOT NULL REFERENCES source (id) ON DELETE CASCADE,
  slug          TEXT    NOT NULL,
  name          TEXT    NOT NULL,
  kind          TEXT    NOT NULL CHECK (kind IN
    ('rounds', 'minutes', 'hours', 'until_rest', 'until_save',
     'until_dispelled', 'permanent', 'manual')),
  amount        INTEGER,
  expires_on    TEXT    NOT NULL DEFAULT 'turn_end' CHECK (expires_on IN
    ('turn_start', 'turn_end')),
  concentration INTEGER NOT NULL DEFAULT 0 CHECK (concentration IN (0, 1)),
  UNIQUE (source_id, slug)
) STRICT;

CREATE TABLE ability_action (
  id         INTEGER PRIMARY KEY,
  source_id  INTEGER NOT NULL REFERENCES source (id) ON DELETE CASCADE,
  slug       TEXT    NOT NULL,
  name       TEXT    NOT NULL,
  feature_id INTEGER REFERENCES feature (id) ON DELETE CASCADE,
  spell_id   INTEGER REFERENCES spell (id) ON DELETE CASCADE,
  item_id    INTEGER REFERENCES item (id) ON DELETE CASCADE,
  activation TEXT    NOT NULL DEFAULT 'manual' CHECK (activation IN
    ('action', 'bonus_action', 'reaction', 'free', 'manual')),
  note       TEXT,
  UNIQUE (source_id, slug),
  CHECK ((feature_id IS NOT NULL) + (spell_id IS NOT NULL)
       + (item_id IS NOT NULL) = 1)
) STRICT;

CREATE TABLE ability_action_cost (
  action_id  INTEGER NOT NULL REFERENCES ability_action (id) ON DELETE CASCADE,
  cost_no    INTEGER NOT NULL CHECK (cost_no > 0),
  kind       TEXT    NOT NULL CHECK (kind IN ('resource', 'spell_slot', 'use')),
  resource_id INTEGER REFERENCES resource (id) ON DELETE CASCADE,
  slot_level INTEGER CHECK (slot_level BETWEEN 1 AND 9),
  amount     INTEGER NOT NULL DEFAULT 1 CHECK (amount > 0),
  PRIMARY KEY (action_id, cost_no),
  CHECK (kind <> 'resource' OR resource_id IS NOT NULL),
  CHECK (kind <> 'spell_slot' OR slot_level IS NOT NULL)
) STRICT;

CREATE TABLE ability_action_step (
  id            INTEGER PRIMARY KEY,
  action_id     INTEGER NOT NULL REFERENCES ability_action (id) ON DELETE CASCADE,
  step_no       INTEGER NOT NULL CHECK (step_no > 0),
  kind          TEXT    NOT NULL CHECK (kind IN
    ('attack', 'damage', 'heal', 'save', 'check', 'apply_effect',
     'spend', 'regain', 'note')),
  ability_id    INTEGER REFERENCES ability (id),
  proficient    INTEGER NOT NULL DEFAULT 0 CHECK (proficient IN (0, 1)),
  bonus         INTEGER NOT NULL DEFAULT 0,
  label         TEXT,
  dc            INTEGER,
  dc_ability_id INTEGER REFERENCES ability (id),
  skill_id      INTEGER REFERENCES skill (id) ON DELETE SET NULL,
  duration_id   INTEGER REFERENCES duration (id) ON DELETE SET NULL,
  condition_id  INTEGER REFERENCES condition (id) ON DELETE SET NULL,
  concentration INTEGER NOT NULL DEFAULT 0 CHECK (concentration IN (0, 1)),
  resource_id   INTEGER REFERENCES resource (id) ON DELETE CASCADE,
  amount        INTEGER,
  note          TEXT,
  text          TEXT,
  UNIQUE (action_id, step_no)
) STRICT;

CREATE TABLE ability_action_step_damage (
  step_id        INTEGER NOT NULL REFERENCES ability_action_step (id) ON DELETE CASCADE,
  damage_no      INTEGER NOT NULL CHECK (damage_no > 0),
  dice           TEXT    NOT NULL,
  damage_type_id INTEGER NOT NULL REFERENCES damage_type (id) ON DELETE CASCADE,
  PRIMARY KEY (step_id, damage_no)
) STRICT;

ALTER TABLE spell ADD COLUMN duration_id INTEGER REFERENCES duration (id);
ALTER TABLE effect ADD COLUMN duration_id INTEGER REFERENCES duration (id);

PRAGMA user_version = 18;