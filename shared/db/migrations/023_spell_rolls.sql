-- =====================================================================
-- 023_spell_rolls.sql  -  what a spell rolls, and what an attack is proficient with
--
-- A spell's attack, save, damage, heal and upcasting are printed per spell, not
-- derived from a class. Storing them lets a pack author a spell the sheet can
-- roll without writing an `actions` entry. A spell with none of these is still
-- listed and castable: the Cast button logs it and spends the slot.
--
-- The proficiency column replaces the boolean. A weapon adds the proficiency
-- bonus through weapon training; a spell attack adds it unconditionally,
-- because proficiency with the spellcasting ability is what the class grants.
-- The old `proficient` flag stays readable for a pack written before this
-- migration. The backfill maps 1 to 'weapon' and leaves 0 at 'none'.
-- =====================================================================

ALTER TABLE ability_action_step ADD COLUMN proficiency TEXT NOT NULL
  DEFAULT 'none' CHECK (proficiency IN ('weapon', 'spell', 'none'));

UPDATE ability_action_step SET proficiency = 'weapon' WHERE proficient = 1;

CREATE TABLE spell_attack (
  spell_id   INTEGER PRIMARY KEY REFERENCES spell (id) ON DELETE CASCADE,
  ability_id INTEGER REFERENCES ability (id) ON DELETE SET NULL,
  bonus      INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE spell_save (
  spell_id   INTEGER PRIMARY KEY REFERENCES spell (id) ON DELETE CASCADE,
  ability_id INTEGER NOT NULL REFERENCES ability (id) ON DELETE RESTRICT
) STRICT;

CREATE TABLE spell_damage (
  spell_id       INTEGER NOT NULL REFERENCES spell (id) ON DELETE CASCADE,
  damage_no      INTEGER NOT NULL CHECK (damage_no > 0),
  dice           TEXT    NOT NULL,
  damage_type_id INTEGER NOT NULL REFERENCES damage_type (id) ON DELETE CASCADE,
  PRIMARY KEY (spell_id, damage_no)
) STRICT;

CREATE TABLE spell_heal (
  spell_id INTEGER PRIMARY KEY REFERENCES spell (id) ON DELETE CASCADE,
  dice     TEXT    NOT NULL
) STRICT;

-- level is the slot level for a leveled spell and the character level for a
-- cantrip, which is what the SRD prints (5, 11, 17). damage_no 0 carries a
-- row that only changes the heal or adds a note.
CREATE TABLE spell_scaling (
  spell_id       INTEGER NOT NULL REFERENCES spell (id) ON DELETE CASCADE,
  level          INTEGER NOT NULL CHECK (level BETWEEN 0 AND 20),
  damage_no      INTEGER NOT NULL DEFAULT 0 CHECK (damage_no >= 0),
  dice           TEXT,
  damage_type_id INTEGER REFERENCES damage_type (id) ON DELETE CASCADE,
  heal           TEXT,
  note           TEXT,
  PRIMARY KEY (spell_id, level, damage_no),
  CHECK (dice IS NULL OR damage_type_id IS NOT NULL)
) STRICT;

PRAGMA user_version = 23;