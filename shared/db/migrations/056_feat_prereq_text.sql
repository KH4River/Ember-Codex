-- =====================================================================
-- 056_feat_prereq_text.sql  -  the prerequisite sentence a feat prints
--
-- Ability and feature prerequisites are structured, but some feats also print
-- a sentence that does not reduce to them ("level 4+, Intelligence, Wisdom or
-- Charisma 13+"). The pack carried it as `prereqText` and the importer dropped
-- it, because no column existed.
-- =====================================================================

ALTER TABLE feat ADD COLUMN prereq_text TEXT;

PRAGMA user_version = 56;