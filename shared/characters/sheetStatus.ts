import { EXHAUSTION } from './sheetExhaustion';
import { conditionName, roundsText } from './sheetText';
import { concentrationRounds } from './sheetViews';
import type { Ref } from '../models/ContentPack';
import type { SheetData } from '../models/Sheet';
import type { Translate } from '../packs/diagnostics';

export interface StatusChip {
  kind: 'concentration' | 'condition' | 'effect' | 'turn';
  label: string;
}

/** The conditions the picker offers: those not already on the sheet, and
 *  exhaustion always, since each press adds a level. */
export function offeredConditions(sheet: SheetData): Ref[] {
  const applied = new Set(sheet.conditions.map((entry) => entry.condition));
  return sheet.conditionContent
    .map((entry) => entry.ref)
    .filter((ref) => ref === EXHAUSTION || !applied.has(ref));
}

/** An hour of concentration would be 600 marks, so only a countable duration
 *  is drawn as marks. */
const MOST_MARKS = 20;

/** What the concentration has left, in words and, when short enough, in marks. */
export function concentrationTrack(
  sheet: SheetData,
  t: Translate
): { left: string | null; marks: { spent: boolean }[] } | null {
  const concentration = sheet.concentration;
  if (concentration === null) return null;
  const rounds = concentrationRounds(sheet);
  if (rounds === null) return { left: uncountedLeft(concentration.remaining, t), marks: [] };
  const left = t({ key: 'sheet.turnsLeft', values: { value: rounds.remaining } });
  if (rounds.total > MOST_MARKS) return { left, marks: [] };
  const marks = Array.from({ length: rounds.total }, (_, index) => ({
    spent: index >= rounds.remaining,
  }));
  return { left, marks };
}

function uncountedLeft(remaining: number | null, t: Translate): string | null {
  if (remaining === null) return null;
  return t({ key: 'sheet.turnsLeft', values: { value: roundsText(remaining, t) } });
}

/** What the status row says is going on, in the order it says it. */
export function statusChips(sheet: SheetData, t: Translate): StatusChip[] {
  return [
    ...concentrationChips(sheet, t),
    ...conditionChips(sheet, t),
    ...effectChips(sheet),
    ...turnChips(sheet, t),
  ];
}

function concentrationChips(sheet: SheetData, t: Translate): StatusChip[] {
  if (sheet.concentration === null) return [];
  const label = `${t({ key: 'sheet.concentrating' })} ${sheet.concentration.name}`;
  return [{ kind: 'concentration', label }];
}

function conditionChips(sheet: SheetData, t: Translate): StatusChip[] {
  return sheet.conditions.map((entry) => ({
    kind: 'condition',
    label: conditionName(sheet, entry.condition, t),
  }));
}

/** The spell being concentrated on already has its own chip. */
function effectChips(sheet: SheetData): StatusChip[] {
  const held = sheet.concentration?.name;
  return sheet.activeEffects
    .filter((effect) => !(effect.concentration && effect.name === held))
    .map((effect) => ({ kind: 'effect', label: effect.name }));
}

function turnChips(sheet: SheetData, t: Translate): StatusChip[] {
  const { turn } = sheet.combat;
  if (turn === 0) return [];
  return [{ kind: 'turn', label: t({ key: 'sheet.turnNumber', values: { turn } }) }];
}
