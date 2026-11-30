-- =====================================================================
-- 026_magical_items.sql  -  a magic item says so
--
-- The sheet orders the inventory magic-first. Guessing from an attunement
-- requirement or a +1 weapon bonus would mislabel a mundane silvered blade and
-- miss a magic rope, so the pack declares the fact. A pack that omits it stays
-- importing: the default is mundane.
-- =====================================================================

ALTER TABLE item ADD COLUMN is_magical_item INTEGER NOT NULL DEFAULT 0
  CHECK (is_magical_item IN (0, 1));

PRAGMA user_version = 26;