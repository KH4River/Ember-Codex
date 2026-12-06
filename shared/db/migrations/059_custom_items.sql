-- =====================================================================
-- 059_custom_items.sql  -  a pack for the items a player writes
--
-- A character stores item references, so an item a player invents has to be a
-- content row like every other. `item.source_id` is NOT NULL, and relaxing it
-- would rebuild the table that weapon, armour, item_effect, character_item and
-- the starting equipment rows all point at. Giving the authored items their own
-- source costs one row and makes them a pack: the Packs page lists it, export
-- writes it to a file, a backup carries it, and removal follows the same usage
-- rules as any other pack.
--
-- The row is seeded here rather than imported so the first item has a home
-- before the player has written anything. `createCustomItem` recreates it if
-- the player removes the pack and then authors another item, so the seed is a
-- convenience rather than a reserved name.
-- =====================================================================

INSERT INTO source (slug, name, version)
VALUES ('ember-custom', 'Custom items', '1');

PRAGMA user_version = 59;