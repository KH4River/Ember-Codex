-- =====================================================================
-- 062_character_roll_preference.sql  -  a character's advantage habits
--
-- The app keeps a default per kind of d20 roll in app_setting. A character
-- who differs, a Barbarian who nearly always attacks with advantage, keeps a
-- row here for that kind alone. No row means the app default.
-- =====================================================================

CREATE TABLE character_roll_preference (
  character_id INTEGER NOT NULL REFERENCES player_character (id) ON DELETE CASCADE,
  roll_kind    TEXT    NOT NULL CHECK (roll_kind IN
    ('weapon_attack', 'spell_attack', 'ability_check', 'skill_check', 'save',
     'initiative', 'death_save', 'concentration_save')),
  preference   TEXT    NOT NULL CHECK (preference IN ('never', 'ask', 'always')),
  PRIMARY KEY (character_id, roll_kind)
) STRICT;

PRAGMA user_version = 62;