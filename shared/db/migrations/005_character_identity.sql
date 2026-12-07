-- =====================================================================
-- 005_character_identity.sql  -  languages and the narrative fields
--
-- 2024 treats alignment and the personality fields as roleplaying aids,
-- not mechanics, so they are nullable free text. Languages ARE a chosen
-- part of creation, so they get their own child table. A character keeps
-- a language it picked even if the pack that owns it is removed: the
-- foreign key is RESTRICT, matching the other chosen content.
-- =====================================================================

CREATE TABLE character_language (
  character_id INTEGER NOT NULL REFERENCES player_character (id) ON DELETE CASCADE,
  language_id  INTEGER NOT NULL REFERENCES language (id) ON DELETE RESTRICT,
  PRIMARY KEY (character_id, language_id)
) STRICT;

ALTER TABLE player_character ADD COLUMN alignment TEXT;
ALTER TABLE player_character ADD COLUMN appearance TEXT;
ALTER TABLE player_character ADD COLUMN backstory TEXT;
ALTER TABLE player_character ADD COLUMN personality_traits TEXT;
ALTER TABLE player_character ADD COLUMN ideals TEXT;
ALTER TABLE player_character ADD COLUMN bonds TEXT;
ALTER TABLE player_character ADD COLUMN flaws TEXT;

PRAGMA user_version = 5;