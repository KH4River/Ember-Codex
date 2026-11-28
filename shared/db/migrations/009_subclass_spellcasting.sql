-- =====================================================================
-- 009_subclass_spellcasting.sql  -  subclasses that cast
--
-- Two 2024 shapes need this. Eldritch Knight and Arcane Trickster give a
-- Fighter or Rogue its own cantrips, prepared list and slots, and a full
-- caster's domain or patron adds always-prepared spells on top of the
-- class's own list.
--
-- The tables mirror the class progression tables so one planner can read
-- both and add them. Subclass rows are keyed by subclass, so removing a
-- subclass takes its progression with it.
--
-- The subclass spell list is pickable, unlike granted_spell, which a
-- feature grants outright and the player never chooses.
-- =====================================================================

ALTER TABLE subclass ADD COLUMN spellcasting_ability_id INTEGER
  REFERENCES ability (id);

CREATE TABLE subclass_cantrip_count (
  subclass_id INTEGER NOT NULL REFERENCES subclass (id) ON DELETE CASCADE,
  class_level INTEGER NOT NULL CHECK (class_level BETWEEN 1 AND 20),
  cantrips    INTEGER NOT NULL CHECK (cantrips >= 0),
  PRIMARY KEY (subclass_id, class_level)
) STRICT;

CREATE TABLE subclass_prepared_count (
  subclass_id  INTEGER NOT NULL REFERENCES subclass (id) ON DELETE CASCADE,
  class_level  INTEGER NOT NULL CHECK (class_level BETWEEN 1 AND 20),
  spell_level  INTEGER NOT NULL CHECK (spell_level BETWEEN 1 AND 9),
  max_prepared INTEGER NOT NULL CHECK (max_prepared >= 0),
  PRIMARY KEY (subclass_id, class_level, spell_level)
) STRICT;

CREATE TABLE subclass_spell_slot (
  subclass_id INTEGER NOT NULL REFERENCES subclass (id) ON DELETE CASCADE,
  class_level INTEGER NOT NULL CHECK (class_level BETWEEN 1 AND 20),
  slot_level  INTEGER NOT NULL CHECK (slot_level BETWEEN 1 AND 9),
  slot_count  INTEGER NOT NULL CHECK (slot_count >= 0),
  PRIMARY KEY (subclass_id, class_level, slot_level)
) STRICT;

CREATE TABLE subclass_spell (
  subclass_id INTEGER NOT NULL REFERENCES subclass (id) ON DELETE CASCADE,
  spell_id    INTEGER NOT NULL REFERENCES spell (id) ON DELETE CASCADE,
  PRIMARY KEY (subclass_id, spell_id)
) STRICT;

PRAGMA user_version = 9;