-- =====================================================================
-- 032_roll_modifier_condition.sql  -  a bonus that is a fraction of a value
--
-- A flat +1 cannot express Jack of All Trades: the bonus is half the
-- proficiency bonus, and only on a check that does not already add it. The
-- bases carry a fraction instead of a decimal so 1/2 stays exact, and each
-- row carries one predicate.
--
-- The identity widens with the predicate and the ability filter. The filter
-- moves off `roll_scope` onto the row: `roll_scope.code` is UNIQUE, so only
-- one `save` row can exist, and the old column could not hold "DEX saves"
-- and "STR saves" at the same time. `roll_scope.ability_id` stays for the
-- databases already installed, but nothing reads it now.
-- =====================================================================

CREATE TABLE effect_roll_modifier_new (
  id             INTEGER PRIMARY KEY,
  effect_id      INTEGER NOT NULL REFERENCES effect (id) ON DELETE CASCADE,
  scope_id       INTEGER NOT NULL REFERENCES roll_scope (id) ON DELETE CASCADE,
  kind           TEXT    NOT NULL
    CHECK (kind IN ('advantage', 'disadvantage', 'flat', 'dice',
                    'reroll_higher', 'reroll_lower',
                    'proficiency', 'ability', 'level')),
  amount         INTEGER NOT NULL DEFAULT 0,
  dice           TEXT,
  damage_type_id INTEGER REFERENCES damage_type (id) ON DELETE SET NULL,
  trigger_text   TEXT,
  -- The row's own ability filter (NULL = any). This is what makes "advantage
  -- on DEX saves" and "on STR saves" two rows; it replaces the scope's column.
  ability_id     INTEGER REFERENCES ability (id) ON DELETE SET NULL,
  basis_id       INTEGER REFERENCES ability (id) ON DELETE SET NULL,
  multiplier_num INTEGER NOT NULL DEFAULT 1 CHECK (multiplier_num > 0),
  multiplier_den INTEGER NOT NULL DEFAULT 1 CHECK (multiplier_den > 0),
  when_kind      TEXT    NOT NULL DEFAULT 'always'
    CHECK (when_kind IN ('always', 'proficient', 'not_proficient', 'ability_at_least')),
  when_ability_id INTEGER REFERENCES ability (id) ON DELETE SET NULL,
  when_min       INTEGER CHECK (when_min IS NULL OR when_min BETWEEN 1 AND 30),
  CHECK (kind NOT IN ('proficiency', 'ability', 'level') OR amount = 0),
  CHECK (kind <> 'ability' OR basis_id IS NOT NULL),
  CHECK (kind = 'ability' OR basis_id IS NULL),
  CHECK (when_kind <> 'ability_at_least'
         OR (when_ability_id IS NOT NULL AND when_min IS NOT NULL))
) STRICT;

-- The old ability filter sat on the scope; copy it onto each row so nothing
-- that relied on it changes meaning.
INSERT INTO effect_roll_modifier_new
  (effect_id, scope_id, kind, amount, dice, damage_type_id, trigger_text, ability_id)
SELECT m.effect_id, m.scope_id, m.kind, m.amount, m.dice, m.damage_type_id,
       m.trigger_text, s.ability_id
  FROM effect_roll_modifier m
  JOIN roll_scope s ON s.id = m.scope_id;

DROP TABLE effect_roll_modifier;
ALTER TABLE effect_roll_modifier_new RENAME TO effect_roll_modifier;

-- A primary key cannot carry the widened identity because two of its columns
-- are nullable and SQLite treats NULLs as distinct. IFNULL restores the
-- guarantee, and the surrogate id gives the importer a stable row identity.
CREATE UNIQUE INDEX effect_roll_modifier_key
  ON effect_roll_modifier (effect_id, scope_id, kind, when_kind,
                           IFNULL(ability_id, 0), IFNULL(when_ability_id, 0),
                           IFNULL(basis_id, 0));

PRAGMA user_version = 32;