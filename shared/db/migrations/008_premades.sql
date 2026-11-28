-- =====================================================================
-- 008_premades.sql  -  level-1 starting characters supplied by a pack
--
-- A premade is a RECIPE, not a stored character: it names the class,
-- species, optional variant and background the player starts from.
-- Quick Build fills abilities, proficiencies, equipment and class picks,
-- and the result is saved through the ordinary character path.
--
-- The four references are the only choices a pack author makes. Level is
-- fixed at 1 so the recipe cannot outrun what Quick Build can generate.
-- Content may live in another installed pack; a premade disappears with
-- the row it points at rather than keeping a dangling recipe.
-- =====================================================================

CREATE TABLE premade (
  id            INTEGER PRIMARY KEY,
  source_id     INTEGER NOT NULL REFERENCES source (id) ON DELETE CASCADE,
  slug          TEXT    NOT NULL,
  name          TEXT    NOT NULL,
  description   TEXT,
  class_id      INTEGER NOT NULL REFERENCES class (id) ON DELETE CASCADE,
  species_id    INTEGER NOT NULL REFERENCES species (id) ON DELETE CASCADE,
  variant_id    INTEGER,
  background_id INTEGER NOT NULL REFERENCES background (id) ON DELETE CASCADE,
  UNIQUE (source_id, slug),
  -- A null variant is allowed; a chosen variant must belong to this species.
  FOREIGN KEY (variant_id, species_id)
    REFERENCES species_variant (id, species_id) ON DELETE CASCADE
) STRICT;

PRAGMA user_version = 8;