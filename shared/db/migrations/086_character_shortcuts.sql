-- =====================================================================
-- 086_character_shortcuts.sql  -  the two sections of a sheet's bar
--
-- A character keeps the two sections its player opens most. Both NULL means
-- the default pair.
-- =====================================================================

ALTER TABLE character_rule_preference ADD COLUMN shortcut_first TEXT CHECK (shortcut_first IN
  ('actions', 'spells', 'abilities', 'features', 'inventory', 'character'));
ALTER TABLE character_rule_preference ADD COLUMN shortcut_second TEXT CHECK (shortcut_second IN
  ('actions', 'spells', 'abilities', 'features', 'inventory', 'character'));

PRAGMA user_version = 86;