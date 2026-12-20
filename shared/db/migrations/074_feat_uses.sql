-- =====================================================================
-- 074_feat_uses.sql  -  a feat can limit its own uses
--
-- Inscription Adept casts a spell once without a slot. A resource hung from a
-- class or a feature, and a free cast from a feature, so a feat had nowhere to
-- keep either. A resource may now name the feat that grants it, and a feat's
-- fixed free casts have their own table, the same shape as `spell_free_cast`.
-- =====================================================================

ALTER TABLE resource ADD COLUMN feat_id INTEGER REFERENCES feat (id) ON DELETE CASCADE;

CREATE TABLE feat_free_cast (
  feat_id     INTEGER NOT NULL REFERENCES feat (id) ON DELETE CASCADE,
  spell_id    INTEGER NOT NULL REFERENCES spell (id) ON DELETE CASCADE,
  interval    TEXT    NOT NULL CHECK (interval IN ('short_rest', 'long_rest')),
  resource_id INTEGER REFERENCES resource (id) ON DELETE SET NULL,
  PRIMARY KEY (feat_id, spell_id)
) STRICT;

PRAGMA user_version = 74;