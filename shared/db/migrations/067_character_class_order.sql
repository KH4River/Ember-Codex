-- =====================================================================
-- 067_character_class_order.sql  -  the order the classes were taken
--
-- The first class is the starting class: it grants the saving throws and the
-- starting package. Rows stored before this share 0 and keep reading in
-- their old order.
-- =====================================================================

ALTER TABLE character_class ADD COLUMN position INTEGER NOT NULL DEFAULT 0
  CHECK (position >= 0);

PRAGMA user_version = 67;