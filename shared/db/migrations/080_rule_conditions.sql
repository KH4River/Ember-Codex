
-- =====================================================================
-- 080_rule_conditions.sql  -  what a rule asks for before it applies
--
-- Rules the tables could not state: the Strength a suit of armour asks for,
-- a bonus that needs armour worn, a bonus for ranged weapons only, what a
-- fighting style does to a damage roll, a feat that asks for one ability or
-- another, the attunement slots a feature adds, a spell choice narrowed to a
-- school or to several class lists, a spell a feat's owner picks and casts
-- without a slot, and a damage bonus for some spells only.
-- =====================================================================

-- Below this Strength score the wearer loses 10 feet of Speed. NULL means the
-- armour asks for none.
ALTER TABLE armour ADD COLUMN strength INTEGER
  CHECK (strength BETWEEN 1 AND 30);

-- The bonus applies only while Light, Medium or Heavy armour is worn.
ALTER TABLE effect_armour_class ADD COLUMN requires_armour INTEGER NOT NULL DEFAULT 0
  CHECK (requires_armour IN (0, 1));

-- NULL means any weapon.
ALTER TABLE effect_roll_modifier ADD COLUMN weapon_range TEXT
  CHECK (weapon_range IN ('melee', 'ranged'));

-- Which spells a spell_damage row applies to. NULL and 0 mean any spell.
ALTER TABLE effect_roll_modifier ADD COLUMN spell_cantrip INTEGER NOT NULL DEFAULT 0
  CHECK (spell_cantrip IN (0, 1));

ALTER TABLE effect_roll_modifier ADD COLUMN spell_class_id INTEGER
  REFERENCES class (id) ON DELETE CASCADE;

ALTER TABLE effect_roll_modifier ADD COLUMN spell_school TEXT;

ALTER TABLE effect_roll_modifier ADD COLUMN spell_damage_type_id INTEGER
  REFERENCES damage_type (id);

-- off_hand_modifier adds the ability modifier to the extra attack of the Light
-- property. two_handed_minimum is the lowest value a damage die counts as when
-- a melee weapon is held in two hands.
CREATE TABLE effect_weapon_style (
  effect_id          INTEGER PRIMARY KEY REFERENCES effect (id) ON DELETE CASCADE,
  off_hand_modifier  INTEGER NOT NULL DEFAULT 0 CHECK (off_hand_modifier IN (0, 1)),
  two_handed_minimum INTEGER CHECK (two_handed_minimum BETWEEN 2 AND 12)
) STRICT;

-- How many magic items the owner can attune to while the effect applies.
CREATE TABLE effect_attunement (
  effect_id INTEGER PRIMARY KEY REFERENCES effect (id) ON DELETE CASCADE,
  max_items INTEGER NOT NULL CHECK (max_items > 3)
) STRICT;

-- 'any' reads the ability rows as alternatives: Strength or Dexterity 13.
ALTER TABLE feat ADD COLUMN ability_prereq_mode TEXT NOT NULL DEFAULT 'all'
  CHECK (ability_prereq_mode IN ('all', 'any'));

-- The spells the feat's own picks name cost no slot at this interval, and the
-- pool counts the uses.
ALTER TABLE feat ADD COLUMN free_cast TEXT
  CHECK (free_cast IN ('at_will', 'short_rest', 'long_rest'));

CREATE TABLE feat_free_cast_resource (
  feat_id     INTEGER PRIMARY KEY REFERENCES feat (id) ON DELETE CASCADE,
  resource_id INTEGER NOT NULL REFERENCES resource (id) ON DELETE CASCADE
) STRICT;

ALTER TABLE feature_choice ADD COLUMN spell_school TEXT;

ALTER TABLE feat_choice ADD COLUMN spell_school TEXT;

-- The class lists a spell choice draws from when it names more than one.
CREATE TABLE feature_choice_spell_class (
  choice_id INTEGER NOT NULL REFERENCES feature_choice (id) ON DELETE CASCADE,
  class_id  INTEGER NOT NULL REFERENCES class (id) ON DELETE CASCADE,
  PRIMARY KEY (choice_id, class_id)
) STRICT;

CREATE TABLE feat_choice_spell_class (
  choice_id INTEGER NOT NULL REFERENCES feat_choice (id) ON DELETE CASCADE,
  class_id  INTEGER NOT NULL REFERENCES class (id) ON DELETE CASCADE,
  PRIMARY KEY (choice_id, class_id)
) STRICT;

INSERT INTO feature_choice_kind (code, description) VALUES
  ('fighting_style', 'A Fighting Style feat'),
  ('skill_or_tool',  'A skill or a tool, in any combination');

PRAGMA user_version = 80;