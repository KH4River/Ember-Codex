-- =====================================================================
-- 024_item_quantity.sql  -  a carried row can reach zero
--
-- Firing the last arrow leaves the quiver empty, not refilled. The old CHECK
-- forced a minimum of one, so spending ammunition could never be saved
-- truthfully. Zero means carried and gone; the sheet keeps the row so the
-- player can buy more against the same item.
-- =====================================================================

CREATE TABLE character_item_new (
  character_id INTEGER NOT NULL REFERENCES player_character (id) ON DELETE CASCADE,
  item_id      INTEGER NOT NULL REFERENCES item (id) ON DELETE RESTRICT,
  quantity     INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  is_equipped  INTEGER NOT NULL DEFAULT 0 CHECK (is_equipped IN (0, 1)),
  is_attuned   INTEGER NOT NULL DEFAULT 0 CHECK (is_attuned IN (0, 1)),
  PRIMARY KEY (character_id, item_id)
) STRICT;

INSERT INTO character_item_new (character_id, item_id, quantity, is_equipped, is_attuned)
SELECT character_id, item_id, quantity, is_equipped, is_attuned
  FROM character_item;

DROP TABLE character_item;
ALTER TABLE character_item_new RENAME TO character_item;

PRAGMA user_version = 24;