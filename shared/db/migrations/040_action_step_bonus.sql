-- =====================================================================
-- 040_action_step_bonus.sql  -  a heal or damage step that adds a value
--
-- Second Wind heals 1d10 plus the Fighter level; Tireless gives 1d8 plus
-- Wisdom in temporary hit points. The dice are the step's own text, so the
-- bonus is a term beside it rather than a number the pack has to bake in.
-- =====================================================================

CREATE TABLE ability_action_step_bonus (
  step_id    INTEGER PRIMARY KEY REFERENCES ability_action_step (id) ON DELETE CASCADE,
  kind       TEXT    NOT NULL CHECK (kind IN
    ('constant', 'class_level', 'character_level', 'half_level',
     'ability_modifier', 'proficiency_bonus')),
  amount     INTEGER,
  ability_id INTEGER REFERENCES ability (id),
  class_id   INTEGER REFERENCES class (id) ON DELETE CASCADE,
  CHECK (kind <> 'constant' OR amount IS NOT NULL),
  CHECK (kind <> 'ability_modifier' OR ability_id IS NOT NULL),
  CHECK (kind <> 'class_level' OR class_id IS NOT NULL)
) STRICT;

PRAGMA user_version = 40;