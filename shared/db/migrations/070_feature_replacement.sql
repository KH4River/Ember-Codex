-- =====================================================================
-- 070_feature_replacement.sql  -  a subclass feature that takes the place of a
-- class feature, and the level a subclass is usually taken from
--
-- A hero class in a pack is a subclass whose features stand in for some of
-- its class features (Death Coil in place of Lay On Hands). The replaced
-- feature stays in the table; the sheet and the creation lists leave it out
-- once the character has the subclass and the replacing feature's level.
-- That the replacing feature belongs to a subclass, and the replaced one to
-- that subclass's class, is checked by the importer, because a CHECK cannot
-- read another row. When the replaced row goes, the link is dropped.
--
-- recommended_level is a hint, never a limit: a hero class usually starts at
-- level 3, and the creation screen says so.
-- =====================================================================

ALTER TABLE feature ADD COLUMN replaces_feature_id INTEGER REFERENCES feature (id) ON DELETE SET NULL;

ALTER TABLE subclass ADD COLUMN recommended_level INTEGER CHECK (recommended_level BETWEEN 1 AND 20);

PRAGMA user_version = 70;