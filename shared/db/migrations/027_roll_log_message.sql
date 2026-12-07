-- =====================================================================
-- 027_roll_log_message.sql  -  the log stores what it means
--
-- A roll-log row is written once and read long after the player may have
-- changed the UI language. Storing only the words freezes that language into
-- history, so a new row also records the catalogue key and its placeholders.
-- The reader prefers the key and falls back to `label`, which stays NOT NULL
-- for the rows written before this column existed. `values_json` is checked by
-- SQLite itself rather than sniffed by every reader.
-- =====================================================================

ALTER TABLE character_roll_log ADD COLUMN message_key TEXT;

ALTER TABLE character_roll_log ADD COLUMN values_json TEXT
  CHECK (values_json IS NULL OR json_valid(values_json));

PRAGMA user_version = 27;