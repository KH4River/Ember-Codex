-- =====================================================================
-- 006_mastery_property_requirements.sql  -  mastery by property, not only
--                                          by category
--
-- Some classes may take Weapon Mastery for a category only when the
-- weapon carries a property. The 2024 Rogue uses Simple weapons and
-- Martial weapons that have Finesse or Light, so the rows are
-- ALTERNATIVES: one row per accepted property, and the weapon needs at
-- least one of them.
--
-- The composite foreign key keeps a requirement inside a category the
-- class may already master, so the category list stays the outer rule.
-- =====================================================================

CREATE TABLE class_mastery_property_requirement (
  class_id    INTEGER NOT NULL,
  category_id INTEGER NOT NULL,
  property_id INTEGER NOT NULL REFERENCES weapon_property (id) ON DELETE CASCADE,
  PRIMARY KEY (class_id, category_id, property_id),
  FOREIGN KEY (class_id, category_id)
    REFERENCES class_weapon_category (class_id, category_id) ON DELETE CASCADE
) STRICT;

PRAGMA user_version = 6;