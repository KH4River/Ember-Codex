-- =====================================================================
-- 054_armour_class_zero_base.sql  -  an AC bonus that is only an ability
--
-- Bladesong adds the Intelligence modifier to AC with no flat part, so a
-- `bonus` row must be able to write base 0. A `formula` still has a positive
-- base; an ability-only formula is not a rule any class prints. Both tables
-- are rebuilt because the child references the parent by name.
-- =====================================================================

PRAGMA defer_foreign_keys = ON;

CREATE TABLE effect_armour_class_ability_new (
  effect_id  INTEGER NOT NULL REFERENCES effect_armour_class (effect_id) ON DELETE CASCADE,
  ability_id INTEGER NOT NULL REFERENCES ability (id) ON DELETE CASCADE,
  PRIMARY KEY (effect_id, ability_id)
) STRICT;

INSERT INTO effect_armour_class_ability_new (effect_id, ability_id)
  SELECT effect_id, ability_id FROM effect_armour_class_ability;

DROP TABLE effect_armour_class_ability;

CREATE TABLE effect_armour_class_new (
  effect_id          INTEGER PRIMARY KEY REFERENCES effect (id) ON DELETE CASCADE,
  kind               TEXT    NOT NULL CHECK (kind IN ('formula', 'bonus')),
  base_ac            INTEGER NOT NULL CHECK (base_ac >= 0),
  requires_no_armour INTEGER NOT NULL DEFAULT 0 CHECK (requires_no_armour IN (0, 1)),
  requires_no_shield INTEGER NOT NULL DEFAULT 0 CHECK (requires_no_shield IN (0, 1)),
  CHECK (kind <> 'formula' OR base_ac > 0)
) STRICT;

INSERT INTO effect_armour_class_new
  (effect_id, kind, base_ac, requires_no_armour, requires_no_shield)
  SELECT effect_id, kind, base_ac, requires_no_armour, requires_no_shield
    FROM effect_armour_class;

DROP TABLE effect_armour_class;

ALTER TABLE effect_armour_class_new RENAME TO effect_armour_class;
ALTER TABLE effect_armour_class_ability_new RENAME TO effect_armour_class_ability;

PRAGMA user_version = 54;