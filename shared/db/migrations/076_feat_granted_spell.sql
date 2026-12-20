-- =====================================================================
-- 076_feat_granted_spell.sql  -  a feat that grants spells
--
-- A feat can say the character always has certain spells prepared (a feat that
-- teaches a spell and lets it be cast once for free). The grant sits on the
-- feat, as granted_spell sits on a feature, and reaches the sheet of every
-- character that holds the feat. These spells do not count against the
-- prepared total and are never written to character_spell.
-- =====================================================================

CREATE TABLE feat_granted_spell (
  feat_id  INTEGER NOT NULL REFERENCES feat (id) ON DELETE CASCADE,
  spell_id INTEGER NOT NULL REFERENCES spell (id) ON DELETE CASCADE,
  PRIMARY KEY (feat_id, spell_id)
) STRICT;

PRAGMA user_version = 76;