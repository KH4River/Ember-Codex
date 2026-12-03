-- =====================================================================
-- 029_content_locale.sql  -  the UI language and the content edition
--
-- The UI catalogue and the pack rows are separate preferences. A player may
-- want Spanish chrome while only English content exists. The UI language is a
-- setting; the theme joins it when the player picks one. The installed edition
-- is `source.locale`, and a translated pack keeps its source key and slugs so
-- the import replaces the rows in place.
--
-- Every pack installed before this migration was English, so the column default
-- is the whole backfill.
-- =====================================================================

ALTER TABLE source ADD COLUMN locale TEXT NOT NULL DEFAULT 'en';

-- `setting_key`, not `key`: the pack format spells its slug column `key`, so a
-- column named `key` could not map back through shared/packs/mapping.ts.
CREATE TABLE app_setting (
  setting_key TEXT PRIMARY KEY,
  value       TEXT NOT NULL
) STRICT;

INSERT INTO app_setting (setting_key, value) VALUES
  ('ui_locale', 'en');

PRAGMA user_version = 29;