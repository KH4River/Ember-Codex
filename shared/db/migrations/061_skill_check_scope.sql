-- =====================================================================
-- 061_skill_check_scope.sql  -  a skill check is not a raw ability check
--
-- Jack of All Trades adds half the proficiency bonus to a skill check the
-- character lacks, not to a plain Strength check. Initiative is treated as a
-- skill check for that row, because it is an ability check you cannot be
-- proficient in except through Alert. `ability_check` names both the skill and
-- the raw case, so the data could not tell them apart. The new code is the one
-- a skill-only effect joins on; a raw check keeps `ability_check` for the rows
-- that genuinely cover any ability check.
--
-- roll_scope.code is a CHECK-constrained closed vocabulary, and SQLite cannot
-- add a value in place, so the table is rebuilt with ids preserved.
-- =====================================================================

PRAGMA defer_foreign_keys = ON;

CREATE TABLE roll_scope_new (
  id         INTEGER PRIMARY KEY,
  code       TEXT    NOT NULL UNIQUE
    CHECK (code IN ('initiative', 'ability_check', 'skill_check', 'save',
                    'attack_roll', 'weapon_attack', 'spell_attack',
                    'weapon_damage', 'spell_damage', 'spell_save_dc',
                    'damage_taken', 'death_save', 'all_attacks',
                    'exhaustion_save')),
  ability_id INTEGER REFERENCES ability (id)
) STRICT;

INSERT INTO roll_scope_new (id, code, ability_id)
  SELECT id, code, ability_id FROM roll_scope;

DROP TABLE roll_scope;

ALTER TABLE roll_scope_new RENAME TO roll_scope;

INSERT INTO roll_scope (code, ability_id) VALUES ('skill_check', NULL);

PRAGMA user_version = 61;