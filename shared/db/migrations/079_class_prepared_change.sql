
-- =====================================================================
-- 079_class_prepared_change.sql  -  when a class changes its prepared spells
--
-- Classes differ in when they may change the spells they have prepared, and
-- in how many: one on gaining a level, one after a long rest, or any number
-- after a long rest. The class states which. NULL means the pack does not
-- say, and the class changes one on gaining a level.
-- =====================================================================

ALTER TABLE class
  ADD COLUMN prepared_change TEXT
  CHECK (prepared_change IN ('level_up', 'long_rest_one', 'long_rest_any'));

PRAGMA user_version = 79;