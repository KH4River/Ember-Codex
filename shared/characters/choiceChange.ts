import type { MessageKey } from '../i18n/en';
import type { PickChange } from '../models/Character';
import type { SheetData } from '../models/Sheet';

/** When a pick already made may be replaced. The content names a rule for each
 *  choice; this module says what the rule allows at a level or after a rest. */

export type ChangeMoment = 'level_up' | 'short_rest' | 'long_rest';
export type ChangeCount = 'none' | 'one' | 'any';

const RULES: Record<PickChange, { moments: readonly ChangeMoment[]; count: ChangeCount }> = {
  level_up: { moments: ['level_up'], count: 'one' },
  long_rest_one: { moments: ['long_rest'], count: 'one' },
  long_rest_any: { moments: ['long_rest'], count: 'any' },
  short_rest_one: { moments: ['short_rest', 'long_rest'], count: 'one' },
  short_rest_any: { moments: ['short_rest', 'long_rest'], count: 'any' },
};

export function changesAt(
  change: PickChange | null | undefined,
  moment: ChangeMoment,
): ChangeCount {
  if (change === null || change === undefined) return 'none';
  const rule = RULES[change];
  if (!rule.moments.includes(moment)) return 'none';
  return rule.count;
}

export type RestMoment = 'short_rest' | 'long_rest';

export const REST_MOMENTS: readonly RestMoment[] = ['short_rest', 'long_rest'];

export const REST_LABELS: Record<RestMoment, MessageKey> = {
  short_rest: 'sheet.shortRest',
  long_rest: 'sheet.longRest',
};

/** The rest an address names; a long one when it names none. */
export function restMomentOf(rest: string | undefined): RestMoment {
  if (rest === 'short_rest') return 'short_rest';
  return 'long_rest';
}

/** The rests after which the sheet has something to change. */
export function restChangeMoments(sheet: SheetData): RestMoment[] {
  const rules: (PickChange | null | undefined)[] = [
    ...sheet.classes.flatMap((entry) => [
      entry.preparedChange,
      entry.cantripChange,
      ...(entry.grantChanges ?? []),
    ]),
    ...sheet.features.flatMap((feature) => feature.changes ?? []),
    ...(sheet.invocations ?? []).flatMap((entry) => entry.opens.map((choice) => choice.change)),
  ];
  return REST_MOMENTS.filter((moment) => rules.some((rule) => changesAt(rule, moment) !== 'none'));
}
