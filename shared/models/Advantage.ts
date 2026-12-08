/** The d20 rolls the player can set a habit for. */
export const ROLL_KINDS = [
  'weapon_attack',
  'spell_attack',
  'ability_check',
  'skill_check',
  'save',
  'initiative',
  'death_save',
  'concentration_save',
] as const;
export type RollKind = (typeof ROLL_KINDS)[number];

export const ADVANTAGE_PREFERENCES = ['never', 'ask', 'always'] as const;
export type AdvantagePreference = (typeof ADVANTAGE_PREFERENCES)[number];

/** A kind without a row follows the level above: character, then app. */
export type RollPreferences = Partial<Record<RollKind, AdvantagePreference>>;

export function isRollKind(value: unknown): value is RollKind {
  return (ROLL_KINDS as readonly unknown[]).includes(value);
}

export function isAdvantagePreference(value: unknown): value is AdvantagePreference {
  return (ADVANTAGE_PREFERENCES as readonly unknown[]).includes(value);
}
