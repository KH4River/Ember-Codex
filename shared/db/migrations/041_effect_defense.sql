-- =====================================================================
-- 041_effect_defense.sql  -  a timed resistance and a granted save
--
-- Rage resists bludgeoning, piercing and slashing only while its window is
-- open; Slippery Mind and Disciplined Survivor grant saving throws the class
-- list never did. Both hang off the effect, so the same row works for a
-- passive feature and for a timed one.
-- =====================================================================

CREATE TABLE effect_damage_modifier (
  effect_id      INTEGER NOT NULL REFERENCES effect (id) ON DELETE CASCADE,
  damage_type_id INTEGER NOT NULL REFERENCES damage_type (id) ON DELETE CASCADE,
  relation       TEXT    NOT NULL CHECK (relation IN ('resistant', 'immune', 'vulnerable')),
  PRIMARY KEY (effect_id, damage_type_id, relation)
) STRICT;

CREATE TABLE effect_save_proficiency (
  effect_id  INTEGER NOT NULL REFERENCES effect (id) ON DELETE CASCADE,
  ability_id INTEGER NOT NULL REFERENCES ability (id) ON DELETE CASCADE,
  PRIMARY KEY (effect_id, ability_id)
) STRICT;

PRAGMA user_version = 41;