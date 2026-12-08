import type { AdvantagePreference } from '../models/Advantage';

export type RollMode = 'normal' | 'advantage' | 'disadvantage';

export interface GrantedModes {
  advantage: boolean;
  disadvantage: boolean;
}

export interface RollPlan {
  /** The mode to roll, or to preselect when the player is asked. */
  mode: RollMode;
  ask: boolean;
}

/** The app may be wrong about what applies, so the player confirms whenever
 *  their habit and the effects disagree. */
export function planRoll(preference: AdvantagePreference, granted: GrantedModes): RollPlan {
  if (preference === 'always') return planAlways(granted);
  const mode = grantedMode(granted);
  const ask = preference === 'ask' || granted.advantage || granted.disadvantage;
  return { mode, ask };
}

function planAlways(granted: GrantedModes): RollPlan {
  if (granted.disadvantage) return { mode: 'normal', ask: true };
  return { mode: 'advantage', ask: false };
}

/** Both at once is a plain roll. */
function grantedMode({ advantage, disadvantage }: GrantedModes): RollMode {
  if (advantage === disadvantage) return 'normal';
  if (advantage) return 'advantage';
  return 'disadvantage';
}

export interface D20Face {
  value: number;
  /** Stands out on the card. Two equal dice both do. */
  kept: boolean;
  /** The one that goes into the sum. */
  counted: boolean;
}

/** The dice in the order they landed. */
export function d20Faces(roll: { dice: number[]; natural: number }): D20Face[] {
  const counted = roll.dice.indexOf(roll.natural);
  return roll.dice.map((value, index) => ({
    value,
    kept: roll.dice.length > 1 && value === roll.natural,
    counted: index === counted,
  }));
}
