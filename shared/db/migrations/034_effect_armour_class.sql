-- =====================================================================
-- 034_effect_armour_class.sql  -  a base AC formula or a flat AC bonus
--
-- Unarmored Defense and Mage Armor replace the unarmored base; Shield adds to
-- whatever the base is. They are two shapes, so `kind` says which: a formula
-- is a base plus the ability modifiers it names, a bonus is a flat number on
-- top. `effect_modifier` cannot carry this, because it moves an ability score.
--
-- The gates are the rules the printed text writes: no body armour, and for the
-- Monk's Unarmored Defense no shield. A shield still adds its own value.
-- =====================================================================

CREATE TABLE effect_armour_class (
  effect_id          INTEGER PRIMARY KEY REFERENCES effect (id) ON DELETE CASCADE,
  kind               TEXT    NOT NULL CHECK (kind IN ('formula', 'bonus')),
  base_ac            INTEGER NOT NULL CHECK (base_ac > 0),
  requires_no_armour INTEGER NOT NULL DEFAULT 0 CHECK (requires_no_armour IN (0, 1)),
  requires_no_shield INTEGER NOT NULL DEFAULT 0 CHECK (requires_no_shield IN (0, 1))
) STRICT;

CREATE TABLE effect_armour_class_ability (
  effect_id  INTEGER NOT NULL REFERENCES effect_armour_class (effect_id) ON DELETE CASCADE,
  ability_id INTEGER NOT NULL REFERENCES ability (id) ON DELETE CASCADE,
  PRIMARY KEY (effect_id, ability_id)
) STRICT;

PRAGMA user_version = 34;