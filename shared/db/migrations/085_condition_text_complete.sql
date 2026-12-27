-- =====================================================================
-- 085_condition_text_complete.sql  -  what each condition does, in full
--
-- The first texts left out parts of the 2024 rules, such as the broken
-- concentration of an incapacitated character. Petrified no longer keeps a
-- character from noticing things, and a frightened one cannot approach the
-- source of the fear even out of sight. Blinded, Deafened, Poisoned and
-- Stunned were already complete.
-- =====================================================================

UPDATE condition SET description = 'You cannot attack the charmer or aim harmful abilities or magic at them. The charmer has advantage on ability checks to deal with you socially.'
 WHERE slug = 'charmed' AND source_id IS NULL;
UPDATE condition SET description = 'Exhaustion adds up, one level each time you receive it. Each level takes 2 off your d20 tests and 5 feet off your speed, and you die at six levels. A long rest removes one level.'
 WHERE slug = 'exhaustion' AND source_id IS NULL;
UPDATE condition SET description = 'You have disadvantage on ability checks and attacks while you can see the source of your fear. You cannot choose to move closer to it, even when you do not see it.'
 WHERE slug = 'frightened' AND source_id IS NULL;
UPDATE condition SET description = 'Your speed is 0 and nothing can raise it. You have disadvantage on attacks against anyone but the grappler, who can drag or carry you by spending extra movement. You can use your action to try to escape with Athletics or Acrobatics. It also ends if the grappler lets go or is incapacitated, or if you are moved out of its reach.'
 WHERE slug = 'grappled' AND source_id IS NULL;
UPDATE condition SET description = 'You cannot take actions, bonus actions or reactions, and you cannot speak. You lose concentration. If you roll initiative in this state, you have disadvantage.'
 WHERE slug = 'incapacitated' AND source_id IS NULL;
UPDATE condition SET description = 'Effects that need to see their target cannot affect you, and what you wear and carry is hidden too. Attacks against you have disadvantage and your attacks have advantage. A creature that can see you anyway ignores all of this. If you roll initiative while invisible, you have advantage.'
 WHERE slug = 'invisible' AND source_id IS NULL;
UPDATE condition SET description = 'You are incapacitated, your speed is 0 and nothing can raise it, and you fail Strength and Dexterity saves. Attacks against you have advantage, and a hit from within 5 feet is a critical hit.'
 WHERE slug = 'paralyzed' AND source_id IS NULL;
UPDATE condition SET description = 'You and the nonmagical things you wear and carry are turned to stone or something like it. You weigh ten times as much and do not age. You are incapacitated, your speed is 0 and nothing can raise it, and you fail Strength and Dexterity saves. Attacks against you have advantage. You are resistant to all damage and cannot be poisoned.'
 WHERE slug = 'petrified' AND source_id IS NULL;
UPDATE condition SET description = 'You can only crawl, or stand up by spending movement equal to half your speed, which you cannot do at speed 0. Your attacks have disadvantage. Attacks against you have advantage from within 5 feet and disadvantage from farther away.'
 WHERE slug = 'prone' AND source_id IS NULL;
UPDATE condition SET description = 'Your speed is 0 and nothing can raise it. Attacks against you have advantage, and your attacks and Dexterity saves have disadvantage.'
 WHERE slug = 'restrained' AND source_id IS NULL;
UPDATE condition SET description = 'You are incapacitated and prone, you drop what you hold, and you do not notice what happens around you. Your speed is 0 and nothing can raise it, and you fail Strength and Dexterity saves. Attacks against you have advantage, and a hit from within 5 feet is a critical hit. You are still prone when you wake up.'
 WHERE slug = 'unconscious' AND source_id IS NULL;

PRAGMA user_version = 85;