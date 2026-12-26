import type { MessageKey } from '../i18n/en';
import type { CharacterRollLogEntry } from '../models/Character';
import type { ActionDetail, CombatState, SheetData } from '../models/Sheet';
import type { Translate } from '../packs/diagnostics';
import {
  deathSaveState,
  recordDeathSave,
  resetDeathSaves,
  type D20Roll,
  type DeathSaveCounts,
  type DeathSaveOutcome,
  type DeathSaveState,
} from './combat';
import { endConcentration } from './sheetConcentration';
import { d20Formula } from './sheetDice';
import { appendLogs, logMessage } from './sheetLog';
import { resourceMax } from './sheetResources';
import { DEATH_SAVE_KEYS } from './sheetText';

export function withDeathSaves(combat: CombatState, counts: DeathSaveCounts): CombatState {
  return {
    ...combat,
    deathSaveSuccesses: counts.successes,
    deathSaveFailures: counts.failures,
  };
}

/** At 0 hit points a character is Unconscious: nothing to do but death saves.
 *  Three failed saves mean death, even when an effect such as sixth-level
 *  exhaustion left hit points behind. */
export function canAct(sheet: SheetData): boolean {
  return sheet.character.hp.current > 0 && sheet.combat.deathSaveFailures < 3;
}

/** Whether an action can be used now: some need another effect open, and some
 *  are only for the moment the character drops to 0 hit points. */
export function actionReady(sheet: SheetData, action: ActionDetail): boolean {
  const window = action.whileActive;
  if (window !== undefined && !sheet.activeEffects.some((entry) => entry.effect === window)) {
    return false;
  }
  if (!action.whenDown) return canAct(sheet);
  if (!hasUses(sheet, action)) return false;
  return sheet.character.hp.current === 0 && sheet.combat.deathSaveFailures < 3;
}

function hasUses(sheet: SheetData, action: ActionDetail): boolean {
  return action.costs.every((cost) => {
    const pool = sheet.resources.find((entry) => entry.ref === cost.resource);
    if (pool === undefined) return true;
    return pool.spent + cost.amount <= (resourceMax(sheet, pool) ?? 0);
  });
}

/** Temporary hit points go first. Damage that lands on a character already at
 *  0 is a failed death save, two when it is a critical hit, and death when it
 *  equals or exceeds the hit point maximum. Damage that takes the last hit
 *  point away starts the counts again and ends concentration, and kills when
 *  what remains equals or exceeds the maximum. */
export function applyDamage(
  sheet: SheetData,
  amount: number,
  t: Translate,
  now: () => number,
  critical = false,
): SheetData {
  const hp = sheet.character.hp;
  const wasDown = hp.current === 0;
  const temp = Math.max(0, hp.temp - amount);
  const overflow = Math.max(0, amount - hp.temp);
  const current = Math.max(0, hp.current - overflow);
  const remainder = overflow - hp.current;
  let combat = sheet.combat;
  const logs: CharacterRollLogEntry[] = [
    logMessage({ key: 'sheet.log.damage', values: { amount } }, 'other', t, now),
  ];

  if (wasDown && overflow > 0) {
    combat = withDeathSaves(combat, failedAtZero(combat, critical, overflow >= hp.max));
    logs.push(logMessage({ key: 'sheet.log.deathSaveFailure' }, 'other', t, now));
  } else if (!wasDown && current === 0) {
    combat = withDeathSaves(combat, resetDeathSaves());
    if (remainder >= hp.max) {
      combat = withDeathSaves(combat, { successes: 0, failures: 3 });
      logs.push(logMessage({ key: 'sheet.log.massiveDamage' }, 'other', t, now));
    }
  }

  const damaged: SheetData = {
    ...sheet,
    character: { ...sheet.character, hp: { ...hp, temp, current } },
    combat,
    rollLog: appendLogs(sheet.rollLog, logs, now),
  };
  if (current > 0) return damaged;
  return endConcentration(damaged, t, now);
}

/** The counts after damage at 0 hit points. */
function failedAtZero(combat: CombatState, critical: boolean, kills: boolean): DeathSaveCounts {
  if (kills) return { successes: 0, failures: 3 };
  let counts = { successes: combat.deathSaveSuccesses, failures: combat.deathSaveFailures };
  counts = recordDeathSave(counts, 'failure');
  if (critical) counts = recordDeathSave(counts, 'failure');
  return counts;
}

/** Healing a character from 0 starts the death-save counts again. */
export function withHealing(sheet: SheetData, amount: number): SheetData {
  const hp = sheet.character.hp;
  const current = Math.min(hp.max, hp.current + amount);
  const next: SheetData = {
    ...sheet,
    character: { ...sheet.character, hp: { ...hp, current } },
  };
  if (hp.current !== 0 || current === 0) return next;
  return { ...next, combat: withDeathSaves(sheet.combat, resetDeathSaves()) };
}

/** Temporary hit points do not stack, so the larger pool stays. */
export function withRegained(sheet: SheetData, temporary: boolean, amount: number): SheetData {
  if (!temporary) return withHealing(sheet, amount);
  const hp = sheet.character.hp;
  const temp = Math.max(hp.temp, amount);
  return { ...sheet, character: { ...sheet.character, hp: { ...hp, temp } } };
}

/** The player sets the temporary pool; the sheet does not add a second one. */
export function setTempHp(sheet: SheetData, temp: number): SheetData {
  return {
    ...sheet,
    character: { ...sheet.character, hp: { ...sheet.character.hp, temp } },
  };
}

/** The manual buttons move the same counters, so a table that rolled its own
 *  dice records the result without the app deciding it. */
export function adjustDeathSave(
  sheet: SheetData,
  result: 'success' | 'failure',
  delta: number,
): SheetData {
  const combat = sheet.combat;
  if (delta > 0) {
    const counts = recordDeathSave(
      { successes: combat.deathSaveSuccesses, failures: combat.deathSaveFailures },
      result,
    );
    return { ...sheet, combat: withDeathSaves(combat, counts) };
  }
  const key: 'deathSaveSuccesses' | 'deathSaveFailures' =
    result === 'success' ? 'deathSaveSuccesses' : 'deathSaveFailures';
  const value = Math.max(0, Math.min(3, combat[key] + delta));
  return { ...sheet, combat: { ...combat, [key]: value } };
}

/** Writes a death save's result: the counts, the hit point a natural 20
 *  gives, and the log row. */
export function applyDeathSave(
  sheet: SheetData,
  outcome: DeathSaveOutcome,
  roll: D20Roll,
  t: Translate,
  now: () => number,
): SheetData {
  let character = sheet.character;
  if (outcome.hitPoints > 0) {
    character = { ...character, hp: { ...character.hp, current: outcome.hitPoints } };
  }
  const entry: CharacterRollLogEntry = {
    ...logMessage({ key: 'sheet.log.deathSave' }, 'save', t, now),
    formula: d20Formula(roll.dice.length),
    total: roll.total,
    detailKey: DEATH_SAVE_KEYS[outcome.code],
  };
  return {
    ...sheet,
    character,
    combat: withDeathSaves(sheet.combat, outcome),
    rollLog: appendLogs(sheet.rollLog, [entry], now),
  };
}

/** The counts, and how they stand. */
export function deathSaves(sheet: SheetData): DeathSaveCounts & { outcome: DeathSaveState } {
  const counts = {
    successes: sheet.combat.deathSaveSuccesses,
    failures: sheet.combat.deathSaveFailures,
  };
  return { ...counts, outcome: deathSaveState(counts) };
}

/** Tapping a pip sets the count to it; tapping the last filled one empties it,
 *  so a mistake can be taken back. */
export function setDeathSaves(
  sheet: SheetData,
  result: 'success' | 'failure',
  pip: number
): SheetData {
  const count = countOf(sheet, result);
  if (pip <= count) {
    let target = pip;
    if (pip === count) {
      target = pip - 1;
    }
    return adjustDeathSave(sheet, result, target - count);
  }
  let next = sheet;
  for (let at = count; at < pip; at += 1) {
    next = adjustDeathSave(next, result, 1);
  }
  return next;
}

function countOf(sheet: SheetData, result: 'success' | 'failure'): number {
  if (result === 'success') {
    return sheet.combat.deathSaveSuccesses;
  }
  return sheet.combat.deathSaveFailures;
}

const DEATH_NOTES: Record<DeathSaveState, MessageKey> = {
  rolling: 'sheet.deathNote',
  stable: 'sheet.deathStableNote',
  dead: 'sheet.deathDeadNote',
};

/** What the death saves' outcome means. */
export function deathNote(outcome: DeathSaveState): MessageKey {
  return DEATH_NOTES[outcome];
}
