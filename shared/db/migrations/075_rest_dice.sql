-- =====================================================================
-- 075_rest_dice.sql  -  a use that returns after a number of long rests
--
-- Some uses come back only after the player has finished a number of Long
-- Rests, rolled with dice (Arathi's Lethargy Resilience waits 1d4; Greater
-- Divine Intervention waits 2d4). A long-rest recovery may name the dice, and
-- the character keeps how many rests a spent use still waits for. NULL means
-- no roll has been made yet.
-- =====================================================================

ALTER TABLE resource_recovery ADD COLUMN rest_dice TEXT
  CHECK (rest_dice IS NULL OR (event = 'long_rest' AND rest_dice GLOB '[1-9]*d[1-9]*'));

ALTER TABLE character_resource ADD COLUMN rests_left INTEGER
  CHECK (rests_left IS NULL OR rests_left >= 0);

PRAGMA user_version = 75;