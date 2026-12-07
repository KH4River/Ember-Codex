-- =====================================================================
-- 015_feat_prerequisites.sql  -  level, feature and repeatability gates
--
-- The SRD API exposes minimum level, a named feature prerequisite and a
-- repeatable flag. A feature prerequisite is a group of alternatives because
-- "requires the Fighting Style feature" means any class's Fighting Style row.
-- Ability prerequisites stay in feat_ability_prereq.
-- =====================================================================

ALTER TABLE feat ADD COLUMN min_level INTEGER
  CHECK (min_level BETWEEN 1 AND 20);

ALTER TABLE feat ADD COLUMN repeatable INTEGER NOT NULL DEFAULT 0
  CHECK (repeatable IN (0, 1));

CREATE TABLE feat_prereq_feature_group (
  feat_id  INTEGER NOT NULL REFERENCES feat (id) ON DELETE CASCADE,
  group_no INTEGER NOT NULL CHECK (group_no > 0),
  choose   INTEGER NOT NULL DEFAULT 1 CHECK (choose > 0),
  PRIMARY KEY (feat_id, group_no)
) STRICT;

CREATE TABLE feat_prereq_feature_option (
  feat_id    INTEGER NOT NULL,
  group_no   INTEGER NOT NULL,
  feature_id INTEGER NOT NULL REFERENCES feature (id) ON DELETE CASCADE,
  PRIMARY KEY (feat_id, group_no, feature_id),
  FOREIGN KEY (feat_id, group_no)
    REFERENCES feat_prereq_feature_group (feat_id, group_no) ON DELETE CASCADE
) STRICT;

PRAGMA user_version = 15;