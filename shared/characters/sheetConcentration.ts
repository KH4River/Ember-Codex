import type { CharacterRollLogEntry } from '../models/Character';
import type { ActiveEffect, SheetData } from '../models/Sheet';
import type { Translate } from '../packs/diagnostics';
import { appendLogs, logMessage } from './sheetLog';

/** An effect that needed concentration ends with it. */
export function withoutConcentration(
  effects: readonly ActiveEffect[],
  concentration: { name: string } | null,
): ActiveEffect[] {
  if (concentration === null) return [...effects];
  return effects.filter(
    (effect) => !(effect.concentration && effect.name === concentration.name),
  );
}

export function endConcentration(sheet: SheetData, t: Translate, now: () => number): SheetData {
  const concentration = sheet.concentration;
  const entries: CharacterRollLogEntry[] = [];
  if (concentration !== null) {
    entries.push(
      logMessage(
        { key: 'sheet.log.endedConcentration', values: { name: concentration.name } },
        'other',
        t,
        now,
      ),
    );
  }
  return {
    ...sheet,
    concentration: null,
    activeEffects: withoutConcentration(sheet.activeEffects, concentration),
    rollLog: appendLogs(sheet.rollLog, entries, now),
  };
}
