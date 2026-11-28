-- =====================================================================
-- 014_starting_equipment.sql  -  packages, gold and a custom-purchase ledger
--
-- Creation is package-first: a class and a background each declare one or more
-- starting packages. A package entry is an item, money, or a nested item
-- choice. The chosen package is recorded so the step can be reopened.
--
-- A custom purchase is a ledger row because a package item is free and the
-- receipt is what proves the cost.
-- =====================================================================

CREATE TABLE starting_equipment_option (
  id            INTEGER PRIMARY KEY,
  source_id     INTEGER NOT NULL REFERENCES source (id) ON DELETE CASCADE,
  slug          TEXT    NOT NULL,
  name          TEXT    NOT NULL,
  class_id      INTEGER REFERENCES class (id) ON DELETE CASCADE,
  background_id INTEGER REFERENCES background (id) ON DELETE CASCADE,
  option_no     INTEGER NOT NULL CHECK (option_no > 0),
  UNIQUE (source_id, slug),
  UNIQUE (class_id, option_no),
  UNIQUE (background_id, option_no),
  CHECK ((class_id IS NOT NULL) + (background_id IS NOT NULL) = 1)
) STRICT;

CREATE TABLE starting_equipment_entry (
  option_id INTEGER NOT NULL REFERENCES starting_equipment_option (id) ON DELETE CASCADE,
  entry_no  INTEGER NOT NULL CHECK (entry_no > 0),
  item_id   INTEGER REFERENCES item (id) ON DELETE CASCADE,
  quantity  INTEGER CHECK (quantity >= 1),
  money_cp  INTEGER CHECK (money_cp >= 0),
  choose    INTEGER CHECK (choose >= 1),
  PRIMARY KEY (option_id, entry_no),
  CHECK (
      (item_id IS NOT NULL)
    + (money_cp IS NOT NULL)
    + (choose IS NOT NULL) = 1
  ),
  CHECK (item_id IS NULL OR quantity IS NOT NULL)
) STRICT;

CREATE TABLE starting_equipment_choice_option (
  option_id INTEGER NOT NULL,
  entry_no  INTEGER NOT NULL,
  item_id   INTEGER NOT NULL REFERENCES item (id) ON DELETE CASCADE,
  PRIMARY KEY (option_id, entry_no, item_id),
  FOREIGN KEY (option_id, entry_no)
    REFERENCES starting_equipment_entry (option_id, entry_no) ON DELETE CASCADE
) STRICT;

CREATE TABLE character_starting_option (
  character_id INTEGER NOT NULL REFERENCES player_character (id) ON DELETE CASCADE,
  option_id    INTEGER NOT NULL REFERENCES starting_equipment_option (id) ON DELETE RESTRICT,
  PRIMARY KEY (character_id, option_id)
) STRICT;

CREATE TABLE character_purchase (
  character_id INTEGER NOT NULL REFERENCES player_character (id) ON DELETE CASCADE,
  item_id      INTEGER NOT NULL REFERENCES item (id) ON DELETE RESTRICT,
  quantity     INTEGER NOT NULL CHECK (quantity >= 1),
  cost_cp      INTEGER NOT NULL CHECK (cost_cp >= 0),
  PRIMARY KEY (character_id, item_id)
) STRICT;

ALTER TABLE player_character ADD COLUMN gold_cp INTEGER NOT NULL DEFAULT 0
  CHECK (gold_cp >= 0);

ALTER TABLE character_rule_preference ADD COLUMN allow_custom_equipment
  INTEGER NOT NULL DEFAULT 0 CHECK (allow_custom_equipment IN (0, 1));

PRAGMA user_version = 14;