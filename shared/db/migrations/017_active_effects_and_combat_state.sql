-- =====================================================================
-- 017_active_effects_and_combat_state.sql  -  the paper the player replaces
--
-- An active effect is character state, not content. It may point at the spell,
-- feature or item that started it, but a manual effect points at nothing.
-- character_condition already carries remaining_rounds; the tracker ticks it.
-- =====================================================================

CREATE TABLE character_active_effect (
  id              INTEGER PRIMARY KEY,
  character_id    INTEGER NOT NULL REFERENCES player_character (id) ON DELETE CASCADE,
  spell_id        INTEGER REFERENCES spell (id) ON DELETE SET NULL,
  feature_id      INTEGER REFERENCES feature (id) ON DELETE SET NULL,
  item_id         INTEGER REFERENCES item (id) ON DELETE SET NULL,
  name            TEXT    NOT NULL,
  duration_kind   TEXT    NOT NULL DEFAULT 'manual' CHECK (duration_kind IN
    ('rounds', 'minutes', 'hours', 'until_rest', 'until_save',
     'until_dispelled', 'permanent', 'manual')),
  duration_amount INTEGER,
  remaining       INTEGER,
  expires_on      TEXT    NOT NULL DEFAULT 'turn_end' CHECK (expires_on IN
    ('turn_start', 'turn_end')),
  concentration   INTEGER NOT NULL DEFAULT 0 CHECK (concentration IN (0, 1)),
  note            TEXT,
  started_round   INTEGER NOT NULL DEFAULT 0,
  CHECK ((spell_id IS NOT NULL) + (feature_id IS NOT NULL)
       + (item_id IS NOT NULL) <= 1)
) STRICT;

CREATE TABLE character_concentration (
  character_id    INTEGER PRIMARY KEY REFERENCES player_character (id) ON DELETE CASCADE,
  spell_id        INTEGER REFERENCES spell (id) ON DELETE SET NULL,
  feature_id      INTEGER REFERENCES feature (id) ON DELETE SET NULL,
  item_id         INTEGER REFERENCES item (id) ON DELETE SET NULL,
  name            TEXT    NOT NULL,
  started_round   INTEGER NOT NULL DEFAULT 0,
  duration_kind   TEXT    NOT NULL DEFAULT 'manual',
  remaining       INTEGER,
  note            TEXT,
  CHECK ((spell_id IS NOT NULL) + (feature_id IS NOT NULL)
       + (item_id IS NOT NULL) <= 1)
) STRICT;

CREATE TABLE character_combat_state (
  character_id INTEGER PRIMARY KEY REFERENCES player_character (id) ON DELETE CASCADE,
  round        INTEGER NOT NULL DEFAULT 0 CHECK (round >= 0),
  turn         INTEGER NOT NULL DEFAULT 0 CHECK (turn >= 0),
  active       INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0, 1)),
  death_save_successes INTEGER NOT NULL DEFAULT 0 CHECK (death_save_successes BETWEEN 0 AND 3),
  death_save_failures  INTEGER NOT NULL DEFAULT 0 CHECK (death_save_failures BETWEEN 0 AND 3),
  updated_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
) STRICT;

CREATE TABLE character_roll_log (
  id           INTEGER PRIMARY KEY,
  character_id INTEGER NOT NULL REFERENCES player_character (id) ON DELETE CASCADE,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  label        TEXT NOT NULL,
  kind         TEXT NOT NULL CHECK (kind IN
    ('attack', 'damage', 'save', 'check', 'initiative', 'other')),
  formula      TEXT,
  total        INTEGER,
  detail       TEXT,
  seed         TEXT,
  source_name  TEXT
) STRICT;

PRAGMA user_version = 17;