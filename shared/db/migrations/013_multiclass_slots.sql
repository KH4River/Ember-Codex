-- =====================================================================
-- 013_multiclass_slots.sql  -  one combined caster table
--
-- The combined table is rules data, not pack content. A class contributes its
-- full level, half its level rounded down, or one third for a third-caster
-- subclass. Pact Magic contributes nothing and keeps its own pool.
--
-- character_spell_slot_spends is rebuilt around a pool because two classes'
-- levels are no longer two independent slot tables.
-- =====================================================================

CREATE TABLE multiclass_spell_slot (
  caster_level INTEGER NOT NULL CHECK (caster_level BETWEEN 1 AND 20),
  slot_level   INTEGER NOT NULL CHECK (slot_level BETWEEN 1 AND 9),
  slot_count   INTEGER NOT NULL CHECK (slot_count >= 0),
  PRIMARY KEY (caster_level, slot_level)
) STRICT;

INSERT INTO multiclass_spell_slot (caster_level, slot_level, slot_count) VALUES
  (1, 1, 2),
  (2, 1, 3),
  (3, 1, 4), (3, 2, 2),
  (4, 1, 4), (4, 2, 3),
  (5, 1, 4), (5, 2, 3), (5, 3, 2),
  (6, 1, 4), (6, 2, 3), (6, 3, 3),
  (7, 1, 4), (7, 2, 3), (7, 3, 3), (7, 4, 1),
  (8, 1, 4), (8, 2, 3), (8, 3, 3), (8, 4, 2),
  (9, 1, 4), (9, 2, 3), (9, 3, 3), (9, 4, 3), (9, 5, 1),
  (10, 1, 4), (10, 2, 3), (10, 3, 3), (10, 4, 3), (10, 5, 2),
  (11, 1, 4), (11, 2, 3), (11, 3, 3), (11, 4, 3), (11, 5, 2), (11, 6, 1),
  (12, 1, 4), (12, 2, 3), (12, 3, 3), (12, 4, 3), (12, 5, 2), (12, 6, 1),
  (13, 1, 4), (13, 2, 3), (13, 3, 3), (13, 4, 3), (13, 5, 2), (13, 6, 1), (13, 7, 1),
  (14, 1, 4), (14, 2, 3), (14, 3, 3), (14, 4, 3), (14, 5, 2), (14, 6, 1), (14, 7, 1),
  (15, 1, 4), (15, 2, 3), (15, 3, 3), (15, 4, 3), (15, 5, 2), (15, 6, 1), (15, 7, 1), (15, 8, 1),
  (16, 1, 4), (16, 2, 3), (16, 3, 3), (16, 4, 3), (16, 5, 2), (16, 6, 1), (16, 7, 1), (16, 8, 1),
  (17, 1, 4), (17, 2, 3), (17, 3, 3), (17, 4, 3), (17, 5, 2), (17, 6, 1), (17, 7, 1), (17, 8, 1), (17, 9, 1),
  (18, 1, 4), (18, 2, 3), (18, 3, 3), (18, 4, 3), (18, 5, 3), (18, 6, 1), (18, 7, 1), (18, 8, 1), (18, 9, 1),
  (19, 1, 4), (19, 2, 3), (19, 3, 3), (19, 4, 3), (19, 5, 3), (19, 6, 2), (19, 7, 1), (19, 8, 1), (19, 9, 1),
  (20, 1, 4), (20, 2, 3), (20, 3, 3), (20, 4, 3), (20, 5, 3), (20, 6, 2), (20, 7, 2), (20, 8, 1), (20, 9, 1);

ALTER TABLE subclass ADD COLUMN casting_progression TEXT NOT NULL DEFAULT 'none'
  CHECK (casting_progression IN ('none', 'full', 'half', 'third'));

CREATE TABLE character_spell_slot_spends_new (
  character_id INTEGER NOT NULL REFERENCES player_character (id) ON DELETE CASCADE,
  pool         TEXT    NOT NULL CHECK (pool IN ('spellcasting', 'pact')),
  slot_level   INTEGER NOT NULL CHECK (slot_level BETWEEN 1 AND 9),
  spent        INTEGER NOT NULL DEFAULT 0 CHECK (spent >= 0),
  short_rest_generation INTEGER NOT NULL DEFAULT 0,
  long_rest_generation  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (character_id, pool, slot_level)
) STRICT;

INSERT INTO character_spell_slot_spends_new
  (character_id, pool, slot_level, spent, short_rest_generation, long_rest_generation)
SELECT character_id, pool, slot_level, MAX(spent), MAX(short_rest_generation),
       MAX(long_rest_generation)
  FROM (
    SELECT s.character_id,
           CASE WHEN c.casting_progression = 'pact' THEN 'pact' ELSE 'spellcasting' END AS pool,
           s.slot_level, s.spent, s.short_rest_generation, s.long_rest_generation
      FROM character_spell_slot_spends s
      JOIN class c ON c.id = s.class_id
  )
 GROUP BY character_id, pool, slot_level;

DROP TABLE character_spell_slot_spends;
ALTER TABLE character_spell_slot_spends_new RENAME TO character_spell_slot_spends;

PRAGMA user_version = 13;