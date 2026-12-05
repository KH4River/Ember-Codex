-- =====================================================================
-- 045_choice_pool.sql  -  which spells a choice offers
--
-- A `spell` choice used to offer the owning class's list at its current
-- maximum. Spell Mastery draws from the character's book, Mystic Arcanum is one
-- exact level, and Signature Spells is two level-3 picks. The pool and the
-- level band are content, not the picker's guess.
-- =====================================================================

ALTER TABLE feature_choice ADD COLUMN pool_kind TEXT
  CHECK (pool_kind IS NULL OR pool_kind IN ('class_spell', 'spellbook'));

ALTER TABLE feature_choice ADD COLUMN min_spell_level INTEGER
  CHECK (min_spell_level IS NULL OR min_spell_level BETWEEN 0 AND 9);

ALTER TABLE feature_choice ADD COLUMN max_spell_level INTEGER
  CHECK (max_spell_level IS NULL OR max_spell_level BETWEEN 0 AND 9);

PRAGMA user_version = 45;