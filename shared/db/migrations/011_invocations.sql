-- =====================================================================
-- 011_invocations.sql  -  Eldritch Invocations
--
-- 010 created the invocation row and the generic choice columns. This
-- migration adds what an invocation needs to be validated and shown: its
-- prerequisites and effects, and the character projection the sheet reads.
-- =====================================================================

CREATE TABLE invocation_prereq_feature (
  invocation_id INTEGER NOT NULL REFERENCES invocation (id) ON DELETE CASCADE,
  feature_id    INTEGER NOT NULL REFERENCES feature (id) ON DELETE CASCADE,
  PRIMARY KEY (invocation_id, feature_id)
) STRICT;

CREATE TABLE invocation_effect (
  invocation_id INTEGER NOT NULL REFERENCES invocation (id) ON DELETE CASCADE,
  effect_id     INTEGER NOT NULL REFERENCES effect (id) ON DELETE CASCADE,
  PRIMARY KEY (invocation_id, effect_id)
) STRICT;

-- 2024 invocations chain: a later invocation can require a pact boon (another
-- invocation) or a patron (a subclass). A feature-only prerequisite is not
-- enough.
CREATE TABLE invocation_prereq_invocation (
  invocation_id          INTEGER NOT NULL REFERENCES invocation (id) ON DELETE CASCADE,
  required_invocation_id INTEGER NOT NULL REFERENCES invocation (id) ON DELETE CASCADE,
  PRIMARY KEY (invocation_id, required_invocation_id),
  CHECK (invocation_id <> required_invocation_id)
) STRICT;

CREATE TABLE invocation_prereq_subclass (
  invocation_id INTEGER NOT NULL REFERENCES invocation (id) ON DELETE CASCADE,
  subclass_id   INTEGER NOT NULL REFERENCES subclass (id) ON DELETE CASCADE,
  PRIMARY KEY (invocation_id, subclass_id)
) STRICT;

CREATE TABLE character_invocation (
  character_id  INTEGER NOT NULL REFERENCES player_character (id) ON DELETE CASCADE,
  invocation_id INTEGER NOT NULL REFERENCES invocation (id) ON DELETE RESTRICT,
  PRIMARY KEY (character_id, invocation_id)
) STRICT;

PRAGMA user_version = 11;