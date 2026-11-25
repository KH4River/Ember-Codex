-- =====================================================================
-- 002_character_image.sql  -  the avatar the creator collects
--
-- A character can store the image its creator picked. The value is a URL
-- or a path, never a data URI: a 100x100 avatar in base64 turns every
-- character row into kilobytes and every export into a blob. The creation
-- page uses a placeholder URL, so the UI does not change.
-- =====================================================================

ALTER TABLE player_character ADD COLUMN image_src TEXT;
ALTER TABLE player_character ADD COLUMN image_alt_text TEXT;

PRAGMA user_version = 2;