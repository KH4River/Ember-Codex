-- =====================================================================
-- 012_spellbook.sql  -  a Wizard's spellbook is not their prepared list
--
-- is_prepared already exists. A prepared Wizard spell must also be in the
-- book; a book spell need not be prepared. Other classes leave the flag off.
-- =====================================================================

ALTER TABLE character_spell ADD COLUMN in_spellbook INTEGER NOT NULL DEFAULT 0
  CHECK (in_spellbook IN (0, 1));

PRAGMA user_version = 12;