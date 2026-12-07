-- =====================================================================
-- 060_spell_duration_rounds.sql  -  the count the tracker ticks, as data
--
-- A spell prints its duration as prose, and the sheet parsed that prose every
-- time an effect started. The parser reads the two bundled editions, but a
-- pack in a third language falls back to nothing and its concentration never
-- ends. The column stores the count once, at import or in the boot repair,
-- and the prose stays for display.
--
-- NULL still means "no countdown": until_dispelled, until_rest, permanent and
-- any duration the parser cannot read. Existing rows are filled by
-- backfillSpellDurations, because a migration is SQL and the count comes from
-- text.
-- =====================================================================

ALTER TABLE spell ADD COLUMN duration_rounds INTEGER
  CHECK (duration_rounds IS NULL OR duration_rounds > 0);

PRAGMA user_version = 60;