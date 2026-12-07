-- =====================================================================
-- 033_active_effect_effect.sql  -  an open window names the effect it runs
--
-- A used feature never changed a roll, because the active row pointed at the
-- feature that started it, not at the effect whose modifiers should apply.
-- The step now names that effect and both rows store it: the step so the pack
-- survives a round trip, the active row so the sheet can find the rows while
-- the window is open.
--
-- SET NULL, not CASCADE: removing a pack must not erase the player's live
-- rows. They keep working as notes, exactly as a provenance column behaves.
-- =====================================================================

ALTER TABLE character_active_effect
  ADD COLUMN effect_id INTEGER REFERENCES effect (id) ON DELETE SET NULL;

ALTER TABLE ability_action_step
  ADD COLUMN effect_id INTEGER REFERENCES effect (id) ON DELETE SET NULL;

PRAGMA user_version = 33;