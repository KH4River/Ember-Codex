-- =====================================================================
-- 043_action_economy.sql  -  an effect that moves an action or adds one
--
-- Cunning Action makes Dash, Disengage and Hide Bonus Actions for a Rogue.
-- Step of the Wind does the same for Dash and Disengage, Patient Defense moves
-- Dodge and Fast Hands moves Utilize. Action Surge grants one extra action for
-- the turn. The first three hang off the passive effect, so the override is
-- content and the Actions table reads it; the extra action is an effect the
-- activation opens, so it leaves the sheet when the turn ends.
-- =====================================================================

CREATE TABLE effect_action_override (
  effect_id  INTEGER NOT NULL REFERENCES effect (id) ON DELETE CASCADE,
  action     TEXT    NOT NULL CHECK (action IN
    ('dash', 'disengage', 'dodge', 'hide', 'help', 'ready', 'search',
     'study', 'utilize', 'influence', 'opportunity')),
  activation TEXT    NOT NULL CHECK (activation IN
    ('action', 'bonus_action', 'reaction', 'free')),
  PRIMARY KEY (effect_id, action)
) STRICT;

CREATE TABLE effect_extra_action (
  effect_id INTEGER PRIMARY KEY REFERENCES effect (id) ON DELETE CASCADE,
  amount    INTEGER NOT NULL CHECK (amount > 0)
) STRICT;

PRAGMA user_version = 43;