-- =====================================================================
-- 083_sheet_rules.sql  -  rules the sheet applies and buttons that pay
--
-- Halfling Luck, Reliable Talent or Disciple of Life change a roll in a way no
-- modifier row can state, so an effect names them as a trait. Sneak Attack and
-- Cutting Words roll dice that grow with the class, Tactical Mind only costs
-- its use when it works, and Relentless Rage is a save the character makes at
-- 0 hit points against a DC that climbs. An invocation can own a pool, an
-- action and the spells it casts for free, and one carried weapon can be the
-- pact weapon.
-- =====================================================================

-- ---- Effects ----

CREATE TABLE effect_trait (
  effect_id   INTEGER NOT NULL REFERENCES effect (id) ON DELETE CASCADE,
  kind        TEXT    NOT NULL CHECK (kind IN
    ('reroll_ones', 'proficient_check_minimum', 'score_floor',
     'concentration_advantage', 'death_save_twenty', 'heal_slot_bonus', 'heal_maximum',
     'heal_caster_bonus', 'long_rest_inspiration', 'spell_recall',
     'spell_die', 'pact_weapon', 'pact_weapon_attacks')),
  amount      INTEGER CHECK (amount > 0),
  ability_id  INTEGER REFERENCES ability (id),
  spell_id    INTEGER REFERENCES spell (id) ON DELETE CASCADE,
  resource_id INTEGER REFERENCES resource (id) ON DELETE CASCADE,
  PRIMARY KEY (effect_id, kind),
  CHECK (kind <> 'score_floor' OR ability_id IS NOT NULL),
  CHECK (kind <> 'spell_die' OR spell_id IS NOT NULL),
  CHECK (kind NOT IN ('proficient_check_minimum', 'death_save_twenty',
                      'heal_slot_bonus', 'heal_caster_bonus', 'spell_die',
                      'pact_weapon_attacks')
         OR amount IS NOT NULL)
) STRICT;

-- An effect that applies only while another one is open (Mindless Rage).
ALTER TABLE effect ADD COLUMN while_effect_id INTEGER
  REFERENCES effect (id) ON DELETE CASCADE;

ALTER TABLE effect_sense RENAME TO effect_sense_legacy;

CREATE TABLE effect_sense (
  effect_id  INTEGER NOT NULL REFERENCES effect (id) ON DELETE CASCADE,
  kind       TEXT    NOT NULL CHECK (kind IN
    ('darkvision', 'blindsight', 'tremorsense', 'truesight',
     'magical_darkness')),
  range_feet INTEGER NOT NULL CHECK (range_feet > 0),
  PRIMARY KEY (effect_id, kind)
) STRICT;

INSERT INTO effect_sense (effect_id, kind, range_feet)
  SELECT effect_id, kind, range_feet FROM effect_sense_legacy;

DROP TABLE effect_sense_legacy;

-- ---- Pools ----

ALTER TABLE resource ADD COLUMN invocation_id INTEGER
  REFERENCES invocation (id) ON DELETE CASCADE;

-- The dice a use rolls, when the use is a roll (Boon of Fate).
ALTER TABLE resource ADD COLUMN use_dice TEXT
  CHECK (use_dice IS NULL OR use_dice GLOB '[1-9]*d[1-9]*');

-- Uses come back until this many are left, not beyond it.
ALTER TABLE resource_recovery ADD COLUMN up_to INTEGER CHECK (up_to > 0);

-- ---- Actions ----

ALTER TABLE ability_action ADD COLUMN max_level INTEGER
  CHECK (max_level BETWEEN 1 AND 20);
ALTER TABLE ability_action ADD COLUMN invocation_id INTEGER
  REFERENCES invocation (id) ON DELETE CASCADE;
ALTER TABLE ability_action ADD COLUMN while_effect_id INTEGER
  REFERENCES effect (id) ON DELETE SET NULL;
ALTER TABLE ability_action ADD COLUMN spend_on_success INTEGER NOT NULL DEFAULT 0
  CHECK (spend_on_success IN (0, 1));
ALTER TABLE ability_action ADD COLUMN when_down INTEGER NOT NULL DEFAULT 0
  CHECK (when_down IN (0, 1));

-- The character's own save. A success gives what the action's step says.
CREATE TABLE ability_action_own_save (
  action_id  INTEGER PRIMARY KEY REFERENCES ability_action (id) ON DELETE CASCADE,
  ability_id INTEGER NOT NULL REFERENCES ability (id),
  dc         INTEGER NOT NULL CHECK (dc > 0),
  dc_per_use INTEGER NOT NULL DEFAULT 0 CHECK (dc_per_use >= 0)
) STRICT;

-- NULL is a spellcasting slot of the level named. A pact slot has only the
-- level the Warlock has reached.
ALTER TABLE ability_action_cost ADD COLUMN pool TEXT CHECK (pool IN ('pact'));

-- The dice are rolled as many times as this ability's modifier, at least once.
ALTER TABLE ability_action_step ADD COLUMN dice_ability_id INTEGER
  REFERENCES ability (id);
-- Who a heal reaches. NULL asks the player each time.
ALTER TABLE ability_action_step ADD COLUMN target TEXT
  CHECK (target IN ('self', 'other'));

-- The damage types the player picks from on each roll.
CREATE TABLE ability_action_step_damage_choice (
  step_id        INTEGER NOT NULL REFERENCES ability_action_step (id) ON DELETE CASCADE,
  choice_no      INTEGER NOT NULL CHECK (choice_no >= 1),
  damage_type_id INTEGER NOT NULL REFERENCES damage_type (id),
  PRIMARY KEY (step_id, choice_no),
  UNIQUE (step_id, damage_type_id)
) STRICT;

CREATE TABLE ability_action_step_dice (
  step_id     INTEGER NOT NULL REFERENCES ability_action_step (id) ON DELETE CASCADE,
  owner_level INTEGER NOT NULL CHECK (owner_level BETWEEN 1 AND 20),
  dice        TEXT    NOT NULL,
  PRIMARY KEY (step_id, owner_level)
) STRICT;

ALTER TABLE ability_action_step_bonus ADD COLUMN plus_ability_id INTEGER
  REFERENCES ability (id);

-- ---- Invocations and the pact weapon ----

CREATE TABLE invocation_spell (
  invocation_id INTEGER NOT NULL REFERENCES invocation (id) ON DELETE CASCADE,
  spell_id      INTEGER NOT NULL REFERENCES spell (id) ON DELETE CASCADE,
  interval      TEXT    NOT NULL CHECK (interval IN ('at_will', 'long_rest')),
  resource_id   INTEGER REFERENCES resource (id) ON DELETE CASCADE,
  maximum_dice  INTEGER NOT NULL DEFAULT 0 CHECK (maximum_dice IN (0, 1)),
  PRIMARY KEY (invocation_id, spell_id)
) STRICT;

ALTER TABLE character_item ADD COLUMN is_pact INTEGER NOT NULL DEFAULT 0
  CHECK (is_pact IN (0, 1));

PRAGMA user_version = 83;