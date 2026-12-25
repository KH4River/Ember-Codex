-- =====================================================================
-- 081_changeable_choices.sql  -  when a choice already made may be changed
--
-- Many rules let a player replace a pick: one on gaining a level, one or all
-- of them after a long rest, one after a short or a long rest. The content
-- states which. NULL, or no row, means the pick stays.
--
-- The migration also adds what three bonuses ask for: a check with one skill,
-- a lowest value, and a longer range for some spells.
-- =====================================================================

-- 'short_rest_one' is a short or a long rest. "One" counts the picks of the
-- whole feature: a Mystic Arcanum feature changes one of its four spells.
ALTER TABLE feature_choice ADD COLUMN change_rule TEXT
  CHECK (change_rule IN ('level_up', 'long_rest_one', 'long_rest_any', 'short_rest_one'));

ALTER TABLE feat_choice ADD COLUMN change_rule TEXT
  CHECK (change_rule IN ('level_up', 'long_rest_one', 'long_rest_any', 'short_rest_one'));

ALTER TABLE class ADD COLUMN cantrip_change TEXT
  CHECK (cantrip_change IN ('level_up', 'long_rest_one'));

-- The feature lets its owner replace one prepared spell on a short rest.
ALTER TABLE feature ADD COLUMN prepared_change TEXT
  CHECK (prepared_change = 'short_rest_one');

-- The picks of a grant slot: a weapon mastery, a Fighting Style feat.
CREATE TABLE class_grant_change (
  class_id    INTEGER NOT NULL REFERENCES class (id) ON DELETE CASCADE,
  grant_kind  TEXT    NOT NULL REFERENCES class_grant_kind (code),
  change_rule TEXT    NOT NULL
    CHECK (change_rule IN ('level_up', 'long_rest_one', 'long_rest_any')),
  PRIMARY KEY (class_id, grant_kind)
) STRICT;

-- The class list a replacement for a granted spell comes from, after a long
-- rest. The replacement has the level of the spell it takes the place of.
ALTER TABLE granted_spell ADD COLUMN swap_class_id INTEGER
  REFERENCES class (id) ON DELETE CASCADE;

-- NULL means any check. The bonus is never lower than min_amount.
ALTER TABLE effect_roll_modifier ADD COLUMN skill_id INTEGER
  REFERENCES skill (id) ON DELETE CASCADE;

ALTER TABLE effect_roll_modifier ADD COLUMN min_amount INTEGER;

-- One effect can add its bonus to two skills.
DROP INDEX effect_roll_modifier_key;
CREATE UNIQUE INDEX effect_roll_modifier_key
  ON effect_roll_modifier (effect_id, scope_id, kind, when_kind,
                           IFNULL(ability_id, 0), IFNULL(when_ability_id, 0),
                           IFNULL(basis_id, 0), IFNULL(skill_id, 0));

-- From owner_level, a cantrip of this class with at least min_range feet of
-- range reaches bonus_range feet further.
CREATE TABLE effect_cantrip_range (
  effect_id   INTEGER PRIMARY KEY REFERENCES effect (id) ON DELETE CASCADE,
  class_id    INTEGER NOT NULL REFERENCES class (id) ON DELETE CASCADE,
  owner_level INTEGER NOT NULL DEFAULT 1 CHECK (owner_level BETWEEN 1 AND 20),
  min_range   INTEGER NOT NULL CHECK (min_range >= 0),
  bonus_range INTEGER NOT NULL CHECK (bonus_range > 0)
) STRICT;

-- The owner's level that opens the action. NULL means it opens with its owner.
ALTER TABLE ability_action ADD COLUMN min_level INTEGER
  CHECK (min_level BETWEEN 1 AND 20);

ALTER TABLE ability_action_step ADD COLUMN temporary INTEGER NOT NULL DEFAULT 0
  CHECK (temporary IN (0, 1));

ALTER TABLE ability_action_step_bonus ADD COLUMN multiplier INTEGER NOT NULL DEFAULT 1
  CHECK (multiplier > 0);

PRAGMA user_version = 81;