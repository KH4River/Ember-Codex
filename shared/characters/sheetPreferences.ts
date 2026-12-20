import {
  ADVANTAGE_PREFERENCES,
  ROLL_KINDS,
  type AdvantagePreference,
  type RollKind,
  type RollPreferences,
} from '../models/Advantage';
import type { SheetData } from '../models/Sheet';
import type { Translate } from '../packs/diagnostics';
import { defaultPreference } from './rollDefaults';

/** '' follows the app default. */
export type PreferenceChoice = AdvantagePreference | '';

export interface RollPreferenceRow {
  kind: RollKind;
  label: string;
  value: PreferenceChoice;
  options: { value: PreferenceChoice; label: string }[];
}

export function rollPreferenceRows(
  sheet: SheetData,
  defaults: RollPreferences,
  t: Translate
): RollPreferenceRow[] {
  return ROLL_KINDS.map((kind) => ({
    kind,
    label: t({ key: `advantage.kind.${kind}` }),
    value: sheet.character.rules.rollPreferences?.[kind] ?? '',
    options: preferenceOptions(defaultPreference(defaults, kind), t),
  }));
}

function preferenceOptions(appDefault: AdvantagePreference, t: Translate) {
  const label = (preference: AdvantagePreference) => t({ key: `advantage.${preference}` });
  const useDefault = t({ key: 'advantage.useDefault', values: { value: label(appDefault) } });
  return [
    { value: '' as const, label: useDefault },
    ...ADVANTAGE_PREFERENCES.map((value) => ({ value, label: label(value) })),
  ];
}

/** '' drops the character's row, so the app default applies. */
export function setRollPreference(
  sheet: SheetData,
  kind: RollKind,
  preference: PreferenceChoice
): SheetData {
  const rollPreferences = { ...sheet.character.rules.rollPreferences };
  if (preference === '') {
    delete rollPreferences[kind];
  } else {
    rollPreferences[kind] = preference;
  }
  const rules = { ...sheet.character.rules, rollPreferences };
  return { ...sheet, character: { ...sheet.character, rules } };
}
