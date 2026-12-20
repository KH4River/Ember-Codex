-- =====================================================================
-- 073_recovery_from_level.sql  -  a recovery that starts at a level
--
-- Some features change when a pool comes back as the owner levels: Font of
-- Inspiration lets a Bard recover Bardic Inspiration on a Short Rest from
-- level 5, where before it came back on a Long Rest only. A recovery row now
-- names the owner level it applies from. 1 is every level, which is what every
-- existing row means.
-- =====================================================================

ALTER TABLE resource_recovery ADD COLUMN from_level INTEGER NOT NULL DEFAULT 1
  CHECK (from_level BETWEEN 1 AND 20);

PRAGMA user_version = 73;