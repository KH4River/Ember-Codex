-- =====================================================================
-- 058_class_spell_owner.sql  -  who put a spell on a class list
--
-- class_spell was a bare junction: the spells a class can learn. A pack that
-- attaches its spells to a class it does not declare writes the same pair, and
-- re-importing that class erased them because the row carried no owner.
-- Recording the writer lets an import clear only the links it wrote; a pack's
-- supplements to the SRD lists survive a reseed, and a language switch no
-- longer drops them. Rows that exist today were written by the class's own
-- source.
-- =====================================================================

ALTER TABLE class_spell
  ADD COLUMN source_id INTEGER REFERENCES source (id) ON DELETE CASCADE;

UPDATE class_spell
   SET source_id = (SELECT source_id FROM class WHERE class.id = class_spell.class_id);

PRAGMA user_version = 58;