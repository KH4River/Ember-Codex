-- =====================================================================
-- 078_hit_dice_spent.sql  -  the hit point dice a character has spent
--
-- A short rest spends hit point dice and a long rest gives all of them back,
-- so the sheet has to remember how many are spent: without it the pool was
-- the character's level on every rest. A multiclass character has a pool per
-- die size, and each pool's total is the sum of the levels of the classes
-- using that die, so only the spent count of each size is stored.
--
-- The 2024 Stunned condition no longer stops movement, so its text drops
-- "cannot move". Unconscious and Petrified now state their Speed of 0.
-- =====================================================================

ALTER TABLE player_character
  ADD COLUMN hit_dice_spent_d6 INTEGER NOT NULL DEFAULT 0 CHECK (hit_dice_spent_d6 >= 0);
ALTER TABLE player_character
  ADD COLUMN hit_dice_spent_d8 INTEGER NOT NULL DEFAULT 0 CHECK (hit_dice_spent_d8 >= 0);
ALTER TABLE player_character
  ADD COLUMN hit_dice_spent_d10 INTEGER NOT NULL DEFAULT 0 CHECK (hit_dice_spent_d10 >= 0);
ALTER TABLE player_character
  ADD COLUMN hit_dice_spent_d12 INTEGER NOT NULL DEFAULT 0 CHECK (hit_dice_spent_d12 >= 0);

UPDATE condition SET description = 'You are incapacitated, you fail Strength and Dexterity saves, and attacks against you have advantage.'
 WHERE slug = 'stunned' AND source_id IS NULL;
UPDATE condition SET description = 'You are incapacitated and prone, unaware, you drop what you hold, your speed is 0, you fail Strength and Dexterity saves, attacks against you have advantage, and a hit from within 5 feet is a critical hit.'
 WHERE slug = 'unconscious' AND source_id IS NULL;
UPDATE condition SET description = 'You are turned to stone: incapacitated, speed 0, unaware of your surroundings, resistant to all damage, you fail Strength and Dexterity saves, attacks against you have advantage, and you do not age.'
 WHERE slug = 'petrified' AND source_id IS NULL;

PRAGMA user_version = 78;