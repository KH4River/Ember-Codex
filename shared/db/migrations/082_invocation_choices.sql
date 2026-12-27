-- =====================================================================
-- 082_invocation_choices.sql  -  the picks an invocation opens
--
-- Some invocations ask for more than taking them: a cantrip to improve, an
-- Origin feat, the spells of a book. The choice stays on the feature that
-- offers the invocations, and this row names the invocation that opens it. A
-- repeatable invocation opens it once for each time it is taken.
-- =====================================================================

INSERT INTO feature_choice_kind (code, description) VALUES
  ('known_cantrip', 'A cantrip the character already knows');

CREATE TABLE feature_choice_invocation (
  choice_id       INTEGER PRIMARY KEY REFERENCES feature_choice (id) ON DELETE CASCADE,
  invocation_id   INTEGER NOT NULL REFERENCES invocation (id) ON DELETE CASCADE,
  -- What a known cantrip must do. 'ranged_damage' is a range of 10 feet or more.
  cantrip_needs   TEXT CHECK (cantrip_needs IN ('damage', 'ranged_damage', 'attack_damage')),
  -- The pick must be a spell the character does not have prepared already.
  unprepared_only INTEGER NOT NULL DEFAULT 0 CHECK (unprepared_only IN (0, 1)),
  -- Every pick may be made again after a short or a long rest.
  every_rest      INTEGER NOT NULL DEFAULT 0 CHECK (every_rest IN (0, 1))
) STRICT;

CREATE INDEX feature_choice_invocation_owner
  ON feature_choice_invocation (invocation_id);

-- The bonus applies only to the cantrips picked for the invocation that
-- carries the effect.
ALTER TABLE effect_roll_modifier ADD COLUMN spell_picked INTEGER NOT NULL DEFAULT 0
  CHECK (spell_picked IN (0, 1));

ALTER TABLE effect_cantrip_range ADD COLUMN spell_picked INTEGER NOT NULL DEFAULT 0
  CHECK (spell_picked IN (0, 1));

-- 1 multiplies bonus_range by the level in the class.
ALTER TABLE effect_cantrip_range ADD COLUMN per_level INTEGER NOT NULL DEFAULT 0
  CHECK (per_level IN (0, 1));

PRAGMA user_version = 82;