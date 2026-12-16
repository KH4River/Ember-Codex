import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import { ROLL_KINDS } from '../models/Advantage';
import { sheetWith } from '../testing/sheet-fixture';
import { rollPreferenceRows, setRollPreference } from './sheetPreferences';

const t = (message: MessageRef): string => translate(EN, message);

describe('roll preferences', () => {
  it('lists every kind, following the app default until the character chooses', () => {
    const rows = rollPreferenceRows(sheetWith(), { weapon_attack: 'ask' }, t);
    expect(rows.map((row) => row.kind)).toEqual([...ROLL_KINDS]);
    expect(rows[0].value).toBe('');
    expect(rows[0].options.map((option) => option.label)).toEqual([
      'Use app default (Ask)',
      'Never',
      'Ask',
      'Always',
    ]);
    expect(rows[1].options[0].label).toBe('Use app default (Never)');
  });

  it('writes a choice and drops it again', () => {
    const chosen = setRollPreference(sheetWith(), 'weapon_attack', 'always');
    expect(chosen.character.rules.rollPreferences).toEqual({ weapon_attack: 'always' });
    expect(rollPreferenceRows(chosen, {}, t)[0].value).toBe('always');
    const dropped = setRollPreference(chosen, 'weapon_attack', '');
    expect(dropped.character.rules.rollPreferences).toEqual({});
  });
});
