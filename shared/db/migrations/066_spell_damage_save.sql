-- =====================================================================
-- 066_spell_damage_save.sql  -  a damage with a save of its own
--
-- A spell stores one save. A wall that is saved against with one ability when
-- it appears and with another by whoever crosses it names the second here.
-- NULL means the damage uses no save of its own.
-- =====================================================================

ALTER TABLE spell_damage ADD COLUMN save_ability_id INTEGER
  REFERENCES ability (id) ON DELETE RESTRICT;

PRAGMA user_version = 66;