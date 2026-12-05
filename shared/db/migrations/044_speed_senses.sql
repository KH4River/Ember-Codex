-- =====================================================================
-- 044_speed_senses.sql  -  movement modes and the sense table
--
-- Roving adds Climb and Swim Speeds equal to Speed, Dragon Wings adds a Fly
-- Speed and Feral Senses adds Blindsight. A speed row now names its kind, so
-- one effect can carry several modes. Darkvision moves into effect_sense,
-- which gives every sense the same shape and a range in feet.
-- =====================================================================

ALTER TABLE effect_speed RENAME TO effect_speed_legacy;

CREATE TABLE effect_speed (
  effect_id   INTEGER NOT NULL REFERENCES effect (id) ON DELETE CASCADE,
  kind        TEXT    NOT NULL CHECK (kind IN
    ('walk', 'fly', 'climb', 'swim', 'hover')),
  speed_delta INTEGER NOT NULL,
  PRIMARY KEY (effect_id, kind)
) STRICT;

INSERT INTO effect_speed (effect_id, kind, speed_delta)
  SELECT effect_id, 'walk', speed_delta FROM effect_speed_legacy;

DROP TABLE effect_speed_legacy;

CREATE TABLE effect_sense (
  effect_id  INTEGER NOT NULL REFERENCES effect (id) ON DELETE CASCADE,
  kind       TEXT    NOT NULL CHECK (kind IN
    ('darkvision', 'blindsight', 'tremorsense', 'truesight')),
  range_feet INTEGER NOT NULL CHECK (range_feet > 0),
  PRIMARY KEY (effect_id, kind)
) STRICT;

INSERT INTO effect_sense (effect_id, kind, range_feet)
  SELECT effect_id, 'darkvision', range_feet FROM effect_darkvision;

DROP TABLE effect_darkvision;

PRAGMA user_version = 44;