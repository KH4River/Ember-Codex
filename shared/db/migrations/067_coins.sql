-- =====================================================================
-- 067_coins.sql  -  the five coins a character holds
--
-- `gold_cp` stays the total. These say how it is held; a total they no longer
-- add up to is read as gold, silver and copper.
-- =====================================================================

ALTER TABLE player_character ADD COLUMN coin_pp INTEGER NOT NULL DEFAULT 0 CHECK (coin_pp >= 0);
ALTER TABLE player_character ADD COLUMN coin_gp INTEGER NOT NULL DEFAULT 0 CHECK (coin_gp >= 0);
ALTER TABLE player_character ADD COLUMN coin_ep INTEGER NOT NULL DEFAULT 0 CHECK (coin_ep >= 0);
ALTER TABLE player_character ADD COLUMN coin_sp INTEGER NOT NULL DEFAULT 0 CHECK (coin_sp >= 0);
ALTER TABLE player_character ADD COLUMN coin_cp INTEGER NOT NULL DEFAULT 0 CHECK (coin_cp >= 0);

PRAGMA user_version = 67;