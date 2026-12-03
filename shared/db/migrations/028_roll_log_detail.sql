-- =====================================================================
-- 028_roll_log_detail.sql  -  the log detail follows the language too
--
-- The label learned to carry a key in 027. The detail line now does the same
-- for a single-sentence outcome; compound detail (dice, DC and rider notes)
-- stays words in `detail`, and a row written before this column keeps that
-- text. A detail is either words or a key, never both, so there is no
-- placeholder column: the keyed details today are fixed sentences.
-- =====================================================================

ALTER TABLE character_roll_log ADD COLUMN detail_key TEXT;

PRAGMA user_version = 28;