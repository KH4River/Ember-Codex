-- =====================================================================
-- 004_ability_method.sql  -  how the six scores were generated
--
-- 2024 offers three methods: the standard array, point cost, and random
-- generation. The method is a creation choice, not a derived value, so it
-- lives with the player's other preferences. Existing characters were all
-- entered by hand, which is what the default records.
-- =====================================================================

ALTER TABLE character_rule_preference ADD COLUMN ability_method TEXT NOT NULL DEFAULT 'manual'
  CHECK (ability_method IN ('standard', 'point-buy', 'manual'));

PRAGMA user_version = 4;