import { abilityShortLabel } from '../i18n/vocabulary';
import type {
  CharacterAbility,
  CharacterBackgroundAsi,
  CharacterOriginFeat,
} from '../models/Character';
import type { AbilityCode } from '../models/ContentPack';
import { ABILITY_SCORE_MAX } from './abilityScores';
import type { Translate } from './creationSources';

export type Distribution = '2/1' | '1/1/1';

export interface BonusState {
  abilities: readonly CharacterAbility[];
  backgroundAbilities: readonly AbilityCode[];
  asi: readonly CharacterBackgroundAsi[];
  /** The shape the player picked, when they picked one. */
  chosen: Distribution | null;
}

export interface BonusChange {
  /** Null leaves the bonuses as they are. */
  asi: CharacterBackgroundAsi[] | null;
  /** Null leaves the shape as it is. */
  chosen: Distribution | null;
}

export type BonusResult = BonusChange | { warning: string } | null;

export interface BonusRow {
  ability: AbilityCode;
  name: string;
  checked: boolean;
  disabled: boolean;
}

export interface BonusView {
  distribution: Distribution;
  /** A stored or imported +2/+1/+1: kept on screen until repaired. */
  legacy: boolean;
  canPlusTwo: boolean;
  canEven: boolean;
  rows: BonusRow[];
  /** Empty unless two bonuses are set under +2/+1. */
  plusTwo: BonusRow[];
}

export function bonusView(state: BonusState, t: Translate): BonusView {
  const distribution = shapeOf(state);
  let plusTwo: BonusRow[] = [];
  if (distribution === '2/1' && state.asi.length === 2) {
    plusTwo = state.asi.map((entry) => ({
      ability: entry.ability,
      name: shortName(entry.ability, t),
      checked: entry.bonus === 2,
      disabled: !canTake(state, entry.ability, 2),
    }));
  }
  return {
    distribution,
    legacy: state.asi.length === 3 && state.asi.some((entry) => entry.bonus === 2),
    canPlusTwo: state.asi.length === 0 || plusTwoPair(state) !== null,
    canEven: state.asi.length <= 3 && allCanTakeOne(state, state.asi),
    rows: state.backgroundAbilities.map((ability) => {
      const checked = state.asi.some((entry) => entry.ability === ability);
      return {
        ability,
        name: shortName(ability, t),
        checked,
        disabled: !checked && !canAdd(state, ability),
      };
    }),
    plusTwo,
  };
}

/** Also how a legacy shape is repaired into one of the two legal ones. */
export function chooseDistribution(
  state: BonusState,
  next: Distribution,
  t: Translate
): BonusResult {
  if (state.asi.length === 0) return { asi: null, chosen: next };
  if (next === '1/1/1') {
    const rows = state.asi.slice(0, 3);
    if (!allCanTakeOne(state, rows)) return refusal(t);
    return { asi: rows.map((entry) => ({ ...entry, bonus: 1 })), chosen: next };
  }
  const pair = plusTwoPair(state);
  if (pair === null) return refusal(t);
  return { asi: pair, chosen: next };
}

export function toggleBonus(
  state: BonusState,
  ability: AbilityCode,
  checked: boolean,
  t: Translate
): BonusResult {
  if (!checked) {
    return { asi: state.asi.filter((entry) => entry.ability !== ability), chosen: null };
  }
  if (state.asi.length >= limitOf(state)) return null;
  const bonus = nextBonus(state);
  if (!canTake(state, ability, bonus)) return refusal(t);
  return { asi: [...state.asi, { ability, bonus }], chosen: null };
}

export function givePlusTwo(state: BonusState, ability: AbilityCode, t: Translate): BonusResult {
  if (!canTake(state, ability, 2)) return refusal(t);
  const asi = state.asi.map((entry) => {
    if (entry.ability === ability) return { ...entry, bonus: 2 };
    return { ...entry, bonus: 1 };
  });
  return { asi, chosen: null };
}

/** What the bonus controls remember between presses. */
export interface BonusMemory {
  chosen: Distribution | null;
  warning: string | null;
}

/** A refusal is shown; a change clears it and may carry new bonuses. */
export function applyBonus(
  memory: BonusMemory,
  result: BonusResult
): { memory: BonusMemory; asi: CharacterBackgroundAsi[] | null } {
  if (result === null) return { memory, asi: null };
  if ('warning' in result) {
    return { memory: { ...memory, warning: result.warning }, asi: null };
  }
  return { memory: { chosen: result.chosen ?? memory.chosen, warning: null }, asi: result.asi };
}

export function chosenOriginFeat(originFeats: readonly CharacterOriginFeat[]): string | null {
  return originFeats[0]?.feat ?? null;
}

export function originFeatRows(ref: string | null): CharacterOriginFeat[] {
  if (ref === null) return [];
  return [{ feat: ref, origin: 'background' }];
}

function shapeOf(state: BonusState): Distribution {
  if (state.chosen !== null) return state.chosen;
  if (state.asi.length === 3 && state.asi.every((entry) => entry.bonus !== 2)) return '1/1/1';
  return '2/1';
}

/** The two rows a legal +2/+1 shape can keep, preferring the current +2. */
function plusTwoPair(state: BonusState): CharacterBackgroundAsi[] | null {
  const takesTwo = (entry: CharacterBackgroundAsi) => canTake(state, entry.ability, 2);
  const plusTwo =
    state.asi.find((entry) => entry.bonus === 2 && takesTwo(entry)) ?? state.asi.find(takesTwo);
  if (plusTwo === undefined) return null;
  const other = state.asi.find(
    (entry) => entry.ability !== plusTwo.ability && canTake(state, entry.ability, 1)
  );
  if (other === undefined) return null;
  return [
    { ability: plusTwo.ability, bonus: 2 },
    { ability: other.ability, bonus: 1 },
  ];
}

function limitOf(state: BonusState): number {
  if (shapeOf(state) === '2/1') return 2;
  return 3;
}

function nextBonus(state: BonusState): number {
  if (shapeOf(state) === '2/1' && state.asi.every((entry) => entry.bonus !== 2)) return 2;
  return 1;
}

function canAdd(state: BonusState, ability: AbilityCode): boolean {
  if (state.asi.length >= limitOf(state)) return false;
  return canTake(state, ability, nextBonus(state));
}

/** A background bonus cannot raise a score above 20. */
function canTake(state: BonusState, ability: AbilityCode, bonus: number): boolean {
  const base = state.abilities.find((entry) => entry.ability === ability)?.base ?? 10;
  return base + bonus <= ABILITY_SCORE_MAX;
}

function allCanTakeOne(state: BonusState, rows: readonly CharacterBackgroundAsi[]): boolean {
  return rows.every((entry) => canTake(state, entry.ability, 1));
}

function shortName(ability: AbilityCode, t: Translate): string {
  return abilityShortLabel(ability, ability, t);
}

function refusal(t: Translate): { warning: string } {
  return {
    warning: t({ key: 'creation.background.bonusCap', values: { max: ABILITY_SCORE_MAX } }),
  };
}
