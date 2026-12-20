-- =====================================================================
-- 072_choice_spell_class.sql  -  a spell choice drawn from one class's list
--
-- A choice such as "two Warlock cantrips" names the class whose spell list it
-- reads, so a spell any pack later adds to that list is offered too, without
-- the choice naming each spell. NULL keeps the existing pools: the owning
-- class's list, the spellbook, or every class. When the class row goes, the
-- choice falls back to its other pool.
-- =====================================================================

ALTER TABLE feature_choice ADD COLUMN spell_class_id INTEGER REFERENCES class (id) ON DELETE SET NULL;

ALTER TABLE feat_choice ADD COLUMN spell_class_id INTEGER REFERENCES class (id) ON DELETE SET NULL;

PRAGMA user_version = 72;