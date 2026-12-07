-- =====================================================================
-- 025_level_history.sql  -  one undo step per level-up
--
-- Levelling changes the character and the level it came from in one write. The
-- snapshot is the character file before the change, so undo rebuilds every
-- projection table through the ordinary writer. It is a step, not an audit log:
-- the next save clears it.
-- =====================================================================

CREATE TABLE character_level_step (
  id           INTEGER PRIMARY KEY,
  character_id INTEGER NOT NULL REFERENCES player_character (id) ON DELETE CASCADE,
  class_ref    TEXT    NOT NULL,
  from_level   INTEGER NOT NULL,
  to_level     INTEGER NOT NULL,
  snapshot     TEXT    NOT NULL,  -- the character JSON before the change
  created_at   TEXT    NOT NULL
) STRICT;
PRAGMA user_version = 25;