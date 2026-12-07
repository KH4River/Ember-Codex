-- =====================================================================
-- 031_condition_text.sql  -  the standard conditions explain themselves
--
-- The fifteen global conditions were seeded with a name and a slug only, so a
-- sheet could say "Prone" and nothing else: a player who did not know the rule
-- had to leave the app. The text below is written for this app, not copied
-- from a rulebook, and it is what the sheet shows when a condition's name is
-- pressed.
--
-- Pack-owned conditions keep their own text. This migration touches only the
-- NULL source_id rows, which are the vocabulary that ships with the app.
-- =====================================================================

UPDATE condition SET description = 'You cannot see. Attacks against you have advantage, your attacks have disadvantage, and a check that needs sight fails.'
 WHERE slug = 'blinded' AND source_id IS NULL;
UPDATE condition SET description = 'You cannot attack the charmer and the charmer has advantage on checks to influence you.'
 WHERE slug = 'charmed' AND source_id IS NULL;
UPDATE condition SET description = 'You cannot hear, and a check that needs hearing fails.'
 WHERE slug = 'deafened' AND source_id IS NULL;
UPDATE condition SET description = 'Each level of exhaustion gives a -2 penalty to d20 tests and cuts your speed by 5 feet. Six levels kill you.'
 WHERE slug = 'exhaustion' AND source_id IS NULL;
UPDATE condition SET description = 'While you can see the source of your fear, you have disadvantage on tests and attacks and cannot move closer to it.'
 WHERE slug = 'frightened' AND source_id IS NULL;
UPDATE condition SET description = 'Your speed is 0. The condition ends if the grappler is incapacitated or you are moved out of its reach.'
 WHERE slug = 'grappled' AND source_id IS NULL;
UPDATE condition SET description = 'You cannot take actions, bonus actions or reactions.'
 WHERE slug = 'incapacitated' AND source_id IS NULL;
UPDATE condition SET description = 'Nothing can see you without magic or a special sense. Attacks against you have disadvantage and your attacks have advantage.'
 WHERE slug = 'invisible' AND source_id IS NULL;
UPDATE condition SET description = 'You are incapacitated and cannot move or speak, and you fail Strength and Dexterity saves. Attacks against you have advantage, and a hit from within 5 feet is a critical hit.'
 WHERE slug = 'paralyzed' AND source_id IS NULL;
UPDATE condition SET description = 'You are turned to stone: incapacitated, unaware of your surroundings, resistant to all damage, and you do not age.'
 WHERE slug = 'petrified' AND source_id IS NULL;
UPDATE condition SET description = 'You have disadvantage on attack rolls and ability checks.'
 WHERE slug = 'poisoned' AND source_id IS NULL;
UPDATE condition SET description = 'You can only crawl, or stand up by spending half your movement. Attacks within 5 feet of you have advantage, and ranged attacks against you have disadvantage.'
 WHERE slug = 'prone' AND source_id IS NULL;
UPDATE condition SET description = 'Your speed is 0, attacks against you have advantage, and your attacks and Dexterity saves have disadvantage.'
 WHERE slug = 'restrained' AND source_id IS NULL;
UPDATE condition SET description = 'You are incapacitated and cannot move, you fail Strength and Dexterity saves, and attacks against you have advantage.'
 WHERE slug = 'stunned' AND source_id IS NULL;
UPDATE condition SET description = 'You are incapacitated and unaware, you drop what you hold and fall prone, you fail Strength and Dexterity saves, attacks against you have advantage, and a hit from within 5 feet is a critical hit.'
 WHERE slug = 'unconscious' AND source_id IS NULL;

PRAGMA user_version = 31;