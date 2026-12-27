-- =====================================================================
-- 077_hit_point_maximum_bonus.sql  -  a bonus to the hit point maximum
--
-- An effect can raise the hit point maximum for each level its owner has:
-- the Dwarf's Dwarven Toughness is 1 per character level, and the Draconic
-- Sorcerer's Draconic Resilience is 1 per Sorcerer level. The stored
-- hp_max already includes what the effects gave, so every reader sees one
-- number. hp_max_bonus records how much of it came from effects, and the
-- sheet adds or removes only the difference when the effects change.
-- =====================================================================

CREATE TABLE effect_hp_max (
  effect_id INTEGER PRIMARY KEY REFERENCES effect (id) ON DELETE CASCADE,
  per_level INTEGER NOT NULL CHECK (per_level > 0)
) STRICT;

ALTER TABLE player_character
  ADD COLUMN hp_max_bonus INTEGER NOT NULL DEFAULT 0 CHECK (hp_max_bonus >= 0);

PRAGMA user_version = 77;