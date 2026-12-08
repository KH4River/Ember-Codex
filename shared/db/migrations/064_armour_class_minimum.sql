-- =====================================================================
-- 064_armour_class_minimum.sql  -  an AC that cannot be lower than a number
--
-- Barkskin neither replaces the base nor adds to it: it raises a total that
-- would be lower. SQLite cannot widen a CHECK in place, so both tables are
-- rebuilt, the child with them because it names the parent.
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
  kind               TEXT    NOT NULL CHECK (kind IN ('formula', 'bonus', 'minimum')),
  base_ac            INTEGER NOT NULL CHECK (base_ac >= 0),
  requires_no_armour INTEGER NOT NULL DEFAULT 0 CHECK (requires_no_armour IN (0, 1)),
  requires_no_shield INTEGER NOT NULL DEFAULT 0 CHECK (requires_no_shield IN (0, 1)),
  requires_no_heavy_armour INTEGER NOT NULL DEFAULT 0
    CHECK (requires_no_heavy_armour IN (0, 1)),
  CHECK (kind = 'bonus' OR base_ac > 0)
) STRICT;

INSERT INTO effect_armour_class_new
  (effect_id, kind, base_ac, requires_no_armour, requires_no_shield,
   requires_no_heavy_armour)
  SELECT effect_id, kind, base_ac, requires_no_armour, requires_no_shield,
         requires_no_heavy_armour
    FROM effect_armour_class;

DROP TABLE effect_armour_class;

ALTER TABLE effect_armour_class_new RENAME TO effect_armour_class;
ALTER TABLE effect_armour_class_ability_new RENAME TO effect_armour_class_ability;

PRAGMA user_version = 64;