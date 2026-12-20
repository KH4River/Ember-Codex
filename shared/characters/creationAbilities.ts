import type { MessageKey } from '../i18n/en';
import { abilityLabel, abilityShortLabel } from '../i18n/vocabulary';
import type {
  AbilityMethod,
  CharacterAbility,
  CharacterAsiBonus,
  CharacterBackgroundAsi,
} from '../models/Character';
import type { AbilityCode } from '../models/ContentPack';
import {
  ABILITY_SCORE_MAX,
  POINT_BUY_BUDGET,
  POINT_BUY_MAX,
  POINT_BUY_MIN,
  STANDARD_ARRAY,
  assignStandardArray,
  blankPointBuy,
  matchesStandardArray,
  pointBuyCost,
  pointBuySpent,
  rollAbilityScores,
  type RandomSource,
} from './abilityScores';
import type { Translate } from './creationSources';
import { abilityModifier, effectiveAbilityScoreFor } from './derive';

export const ABILITY_METHODS: readonly { value: AbilityMethod; labelKey: MessageKey }[] = [
  { value: 'standard', labelKey: 'creation.abilities.method.standard' },
  { value: 'point-buy', labelKey: 'creation.abilities.method.pointBuy' },
  { value: 'manual', labelKey: 'creation.abilities.method.manual' },
];

/** One line per ability, shown only when the player asks for it. */
const EXPLANATION: Record<AbilityCode, MessageKey> = {
  STR: 'creation.abilities.explain.STR',
  DEX: 'creation.abilities.explain.DEX',
  CON: 'creation.abilities.explain.CON',
  INT: 'creation.abilities.explain.INT',
  WIS: 'creation.abilities.explain.WIS',
  CHA: 'creation.abilities.explain.CHA',
};

export interface AbilityCard {
  ability: AbilityCode;
  name: string;
  shortName: string;
  explanationKey: MessageKey;
  base: number;
  /** The base plus the background and ASI bonuses; never edited here. */
  finalScore: number;
  modifier: string;
  proficient: boolean;
  backgroundBonus: number;
  asiBonus: number;
  maxBase: number;
  cost: number;
  canRaise: boolean;
  canLower: boolean;
}

export interface AbilityInputs {
  abilities: readonly CharacterAbility[];
  backgroundAsi: readonly CharacterBackgroundAsi[];
  asiBonuses: readonly CharacterAsiBonus[];
}

export function abilityCards(
  inputs: AbilityInputs,
  names: Readonly<Record<string, string>>,
  t: Translate
): AbilityCard[] {
  return inputs.abilities.map((entry) => {
    const code = entry.ability;
    const finalScore = effectiveAbilityScoreFor(
      code,
      entry.base,
      inputs.backgroundAsi,
      inputs.asiBonuses
    );
    return {
      ability: code,
      name: abilityLabel(code, names[code] ?? code, t),
      shortName: abilityShortLabel(code, code, t),
      explanationKey: EXPLANATION[code],
      base: entry.base,
      finalScore,
      modifier: modifierText(finalScore),
      proficient: entry.proficient,
      backgroundBonus: bonusOf(inputs.backgroundAsi, code),
      asiBonus: bonusOf(inputs.asiBonuses, code),
      maxBase: maxBase(inputs.backgroundAsi, code),
      cost: pointBuyCost(entry.base) ?? 0,
      canRaise: canBuy(inputs.abilities, entry, entry.base + 1),
      canLower: entry.base > POINT_BUY_MIN,
    };
  });
}

/** A score's modifier as the card writes it, zero included. */
export function modifierText(score: number): string {
  const modifier = abilityModifier(score);
  if (modifier >= 0) return `+${modifier}`;
  return `${modifier}`;
}

export function pointBuyTally(abilities: readonly CharacterAbility[]): {
  spent: number;
  left: number;
} {
  const spent = pointBuySpent(abilities.map((entry) => entry.base)) ?? 0;
  return { spent, left: POINT_BUY_BUDGET - spent };
}

/** The new scores, or null when the method leaves them as they are. */
export function scoresForMethod(
  abilities: readonly CharacterAbility[],
  method: AbilityMethod
): CharacterAbility[] | null {
  const scores = abilities.map((entry) => entry.base);
  if (method === 'standard') {
    if (matchesStandardArray(scores)) return null;
    return assignStandardArray(abilities);
  }
  if (method === 'point-buy') {
    const spent = pointBuySpent(scores);
    if (spent !== null && spent <= POINT_BUY_BUDGET) return null;
    return blankPointBuy(abilities);
  }
  return null;
}

/** What picking a method changes, or null when it is already in use. */
export function methodChange(
  abilities: readonly CharacterAbility[],
  current: AbilityMethod,
  next: AbilityMethod
): { method: AbilityMethod; abilities: CharacterAbility[] | null } | null {
  if (current === next) return null;
  return { method: next, abilities: scoresForMethod(abilities, next) };
}

/** The stored names by code, for the codes the catalogue does not name. */
export function abilityNames(
  rows: readonly { code: string; name: string }[]
): Record<string, string> {
  const names: Record<string, string> = {};
  for (const row of rows) names[row.code] = row.name;
  return names;
}

/** The standard values; one held by another ability names it. */
export function standardOptions(
  abilities: readonly CharacterAbility[],
  ability: AbilityCode,
  t: Translate
): { value: string; label: string }[] {
  return STANDARD_ARRAY.map((value) => {
    const holder = abilities.find((entry) => entry.ability !== ability && entry.base === value);
    let label = `${value}`;
    if (holder !== undefined) {
      label = `${value} (${abilityShortLabel(holder.ability, holder.ability, t)})`;
    }
    return { value: `${value}`, label };
  });
}

/** All six as if each were 4d6 drop lowest. */
export function rolledScores(
  abilities: readonly CharacterAbility[],
  random?: RandomSource
): CharacterAbility[] {
  const scores = rollAbilityScores(random);
  return abilities.map((entry, index) => ({ ...entry, base: scores[index] ?? 10 }));
}

/** A typed score. An empty box or a fraction is ignored; a value outside the
 *  range is pulled back to the nearest legal score. */
export function manualScore(
  abilities: readonly CharacterAbility[],
  backgroundAsi: readonly CharacterBackgroundAsi[],
  ability: AbilityCode,
  value: string
): CharacterAbility[] | null {
  if (value.trim() === '') return null;
  const score = Number(value);
  if (!Number.isInteger(score)) return null;
  const base = Math.min(maxBase(backgroundAsi, ability), Math.max(1, score));
  return withBase(abilities, ability, base);
}

/** Each standard value is used once. Picking one that is already assigned
 *  swaps the two, so the set never changes. */
export function standardScore(
  abilities: readonly CharacterAbility[],
  ability: AbilityCode,
  value: string
): CharacterAbility[] | null {
  const chosen = Number(value);
  if (!(STANDARD_ARRAY as readonly number[]).includes(chosen)) return null;
  const current = abilities.find((entry) => entry.ability === ability);
  if (current === undefined) return null;
  const holder = abilities.find((entry) => entry.ability !== ability && entry.base === chosen);
  return abilities.map((entry) => {
    if (entry.ability === ability) return { ...entry, base: chosen };
    if (entry.ability === holder?.ability) return { ...entry, base: current.base };
    return entry;
  });
}

export function pointBuyStep(
  abilities: readonly CharacterAbility[],
  ability: AbilityCode,
  delta: 1 | -1
): CharacterAbility[] | null {
  const current = abilities.find((entry) => entry.ability === ability);
  if (current === undefined) return null;
  const next = current.base + delta;
  if (!canBuy(abilities, current, next)) return null;
  return withBase(abilities, ability, next);
}

function canBuy(
  abilities: readonly CharacterAbility[],
  current: CharacterAbility,
  next: number
): boolean {
  if (next < POINT_BUY_MIN || next > POINT_BUY_MAX) return false;
  if (next <= current.base) return true;
  const paid = pointBuyCost(current.base);
  const cost = pointBuyCost(next);
  if (paid === null || cost === null) return false;
  return cost - paid <= pointBuyTally(abilities).left;
}

/** A background bonus is added later, so it lowers the headroom here. */
function maxBase(backgroundAsi: readonly CharacterBackgroundAsi[], ability: AbilityCode): number {
  return Math.max(1, ABILITY_SCORE_MAX - bonusOf(backgroundAsi, ability));
}

function withBase(
  abilities: readonly CharacterAbility[],
  ability: AbilityCode,
  base: number
): CharacterAbility[] {
  return abilities.map((entry) => {
    if (entry.ability !== ability) return entry;
    return { ...entry, base };
  });
}

function bonusOf(
  bonuses: readonly { ability: AbilityCode; bonus: number }[],
  ability: AbilityCode
): number {
  return bonuses
    .filter((entry) => entry.ability === ability)
    .reduce((sum, entry) => sum + entry.bonus, 0);
}
