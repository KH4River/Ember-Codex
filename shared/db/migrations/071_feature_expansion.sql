-- =====================================================================
-- 071_feature_expansion.sql  -  a subclass feature that widens a class feature
--
-- Where a replacement takes a class feature's place, an expansion keeps it and
-- adds to it: the Demon Hunter's Fighting Style adds an option to the Ranger's
-- Fighting Style, and both stay on the sheet. The link only says which feature
-- is widened, so the sheet can say so. That the widening feature belongs to a
-- subclass, and the widened one to that subclass's class, is checked by the
-- importer, because a CHECK cannot read another row. When the widened row
-- goes, the link is dropped.
-- =====================================================================

ALTER TABLE feature ADD COLUMN expands_feature_id INTEGER REFERENCES feature (id) ON DELETE SET NULL;

PRAGMA user_version = 71;