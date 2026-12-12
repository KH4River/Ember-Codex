import { conditionLabel } from '../../../shared/characters/sheetText';
import type { SheetData } from '../../../shared/models/Sheet';
import type { Translate } from '../../../shared/packs/diagnostics';

export interface StatusChip {
  kind: 'concentration' | 'condition' | 'effect' | 'turn';
  label: string;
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
    label: conditionLabel(entry.condition, t),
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
