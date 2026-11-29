-- =====================================================================
-- 020_prepared_total.sql  -  one prepared total per class level
--
-- The 2024 tables publish a single number of prepared spells for each class
-- level; there is no per-spell-level prepared count to store. The old shape
-- (class_level, spell_level) belongs to the 2014 ruleset, where a class could
-- prepare a different number for each spell level, and the reader never summed
-- the rows: it took the highest one. The column was therefore never data.
--
-- The rebuild keeps what the reader saw, MAX per level, so an imported
-- per-level pack behaves the same after the change as before it.
--
-- Read time no longer adds the casting-ability modifier. The 2024 column is
-- already the total, unlike the 2014 table this shape was built for.
-- =====================================================================

CREATE TABLE class_prepared_count_new (
  class_id     INTEGER NOT NULL REFERENCES class (id) ON DELETE CASCADE,
  class_level  INTEGER NOT NULL CHECK (class_level BETWEEN 1 AND 20),
  max_prepared INTEGER NOT NULL CHECK (max_prepared >= 0),
  PRIMARY KEY (class_id, class_level)
) STRICT;

INSERT INTO class_prepared_count_new (class_id, class_level, max_prepared)
SELECT class_id, class_level, MAX(max_prepared)
  FROM class_prepared_count
 GROUP BY class_id, class_level;

DROP TABLE class_prepared_count;
ALTER TABLE class_prepared_count_new RENAME TO class_prepared_count;

CREATE TABLE subclass_prepared_count_new (
  subclass_id  INTEGER NOT NULL REFERENCES subclass (id) ON DELETE CASCADE,
  class_level  INTEGER NOT NULL CHECK (class_level BETWEEN 1 AND 20),
  max_prepared INTEGER NOT NULL CHECK (max_prepared >= 0),
  PRIMARY KEY (subclass_id, class_level)
) STRICT;

INSERT INTO subclass_prepared_count_new (subclass_id, class_level, max_prepared)
SELECT subclass_id, class_level, MAX(max_prepared)
  FROM subclass_prepared_count
 GROUP BY subclass_id, class_level;

DROP TABLE subclass_prepared_count;
ALTER TABLE subclass_prepared_count_new RENAME TO subclass_prepared_count;

PRAGMA user_version = 20;