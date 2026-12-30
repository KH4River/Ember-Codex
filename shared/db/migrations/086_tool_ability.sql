-- A tool check uses one ability. Older packs carry none, so it may be NULL.
ALTER TABLE tool ADD COLUMN ability_id INTEGER REFERENCES ability (id);

PRAGMA user_version = 86;