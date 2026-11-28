-- =====================================================================
-- 016_sheet_resources.sql  -  pools a feature or class grants
--
-- A resource's maximum is a sum of terms, so a homebrew "1 + WIS" pool and
-- Ki's class level are the same shape. A term this version cannot evaluate is
-- `manual`, and the player types the maximum.
-- =====================================================================

CREATE TABLE resource (
  id            INTEGER PRIMARY KEY,
  source_id     INTEGER NOT NULL REFERENCES source (id) ON DELETE CASCADE,
  slug          TEXT    NOT NULL,
  name          TEXT    NOT NULL,
  class_id      INTEGER REFERENCES class (id) ON DELETE CASCADE,
  feature_id    INTEGER REFERENCES feature (id) ON DELETE CASCADE,
  display_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE (source_id, slug),
  CHECK (class_id IS NULL OR feature_id IS NULL)
) STRICT;

CREATE TABLE resource_max_term (
  resource_id INTEGER NOT NULL REFERENCES resource (id) ON DELETE CASCADE,
  term_no     INTEGER NOT NULL CHECK (term_no > 0),
  kind        TEXT NOT NULL CHECK (kind IN
    ('constant', 'class_level', 'character_level', 'ability_modifier',
     'proficiency_bonus', 'half_level', 'manual')),
  amount      INTEGER,
  multiplier  INTEGER NOT NULL DEFAULT 1,
  ability_id  INTEGER REFERENCES ability (id),
  class_id    INTEGER REFERENCES class (id) ON DELETE CASCADE,
  note        TEXT,
  PRIMARY KEY (resource_id, term_no),
  CHECK (kind <> 'constant' OR amount IS NOT NULL),
  CHECK (kind <> 'ability_modifier' OR ability_id IS NOT NULL)
) STRICT;

-- amount NULL means "all".
CREATE TABLE resource_recovery (
  resource_id INTEGER NOT NULL REFERENCES resource (id) ON DELETE CASCADE,
  event       TEXT NOT NULL CHECK (event IN
    ('short_rest', 'long_rest', 'turn_start', 'initiative', 'manual')),
  amount      INTEGER CHECK (amount IS NULL OR amount >= 0),
  PRIMARY KEY (resource_id, event)
) STRICT;

CREATE TABLE character_resource (
  character_id INTEGER NOT NULL REFERENCES player_character (id) ON DELETE CASCADE,
  resource_id  INTEGER NOT NULL REFERENCES resource (id) ON DELETE RESTRICT,
  spent        INTEGER NOT NULL DEFAULT 0 CHECK (spent >= 0),
  max_override INTEGER CHECK (max_override IS NULL OR max_override >= 0),
  short_rest_generation INTEGER NOT NULL DEFAULT 0,
  long_rest_generation  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (character_id, resource_id)
) STRICT;

PRAGMA user_version = 16;