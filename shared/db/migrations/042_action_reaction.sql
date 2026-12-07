-- =====================================================================
-- 042_action_reaction.sql  -  a reaction that mitigates or rerolls
--
-- Uncanny Dodge halves the damage of a hit; Deflect Attacks reduces it by
-- 1d10 + DEX + Monk level; Slow Fall reduces it by 5 × Monk level. Indomitable
-- and Disciplined Survivor reroll a failed save. Both hang off the action, so
-- the button and its rule stay one row.
-- =====================================================================

CREATE TABLE ability_action_mitigation (
  action_id   INTEGER PRIMARY KEY REFERENCES ability_action (id) ON DELETE CASCADE,
  trigger     TEXT    NOT NULL CHECK (trigger IN ('hit', 'damage', 'fall')),
  operation   TEXT    NOT NULL CHECK (operation IN ('half', 'reduce')),
  dice        TEXT,
  ability_id  INTEGER REFERENCES ability (id),
  class_id    INTEGER REFERENCES class (id) ON DELETE CASCADE,
  multiplier  INTEGER NOT NULL DEFAULT 1 CHECK (multiplier > 0)
) STRICT;

CREATE TABLE ability_action_reroll (
  action_id  INTEGER PRIMARY KEY REFERENCES ability_action (id) ON DELETE CASCADE,
  trigger    TEXT    NOT NULL CHECK (trigger = 'save_failed'),
  bonus_kind TEXT    NOT NULL CHECK (bonus_kind IN
    ('constant', 'class_level', 'character_level', 'half_level',
     'ability_modifier', 'proficiency_bonus')),
  amount     INTEGER,
  ability_id INTEGER REFERENCES ability (id),
  class_id   INTEGER REFERENCES class (id) ON DELETE CASCADE,
  CHECK (bonus_kind <> 'constant' OR amount IS NOT NULL),
  CHECK (bonus_kind <> 'ability_modifier' OR ability_id IS NOT NULL),
  CHECK (bonus_kind <> 'class_level' OR class_id IS NOT NULL)
) STRICT;

PRAGMA user_version = 42;