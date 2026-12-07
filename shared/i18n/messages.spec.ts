import { EN } from './en';
import { ES } from './es';
import { translate } from './messages';
import { serverTranslator } from './server';

/** The catalogue is the only place a sentence may live, so its own shape is
 *  what these tests protect: a key that renders empty, a placeholder nobody
 *  fills, and a value dropped in the wrong slot. */

describe('the English catalogue', () => {
  it('never ships an empty sentence', () => {
    for (const [key, value] of Object.entries(EN)) {
      expect(value.trim(), key).not.toBe('');
    }
  });

  it('names its placeholders the way translate reads them', () => {
    for (const [key, value] of Object.entries(EN)) {
      for (const placeholder of value.matchAll(/\{([^}]*)\}/g)) {
        expect(placeholder[1], key).toMatch(/^\w+$/);
      }
    }
  });

  it('keeps a key that carries no placeholders when none are supplied', () => {
    expect(translate(EN, { key: 'sheet.deathSave.stable' })).toBe('Stable');
  });

  it('fills every placeholder the sentence names', () => {
    expect(
      translate(EN, {
        key: 'sheet.roll.effect.flat',
        values: { effect: 'Rage', amount: '+2' },
      }),
    ).toBe('Rage: +2');
  });

  it('leaves an unfilled placeholder visible instead of dropping it', () => {
    expect(
      translate(EN, { key: 'sheet.roll.effect.flat', values: { effect: 'Rage' } }),
    ).toBe('Rage: {amount}');
  });
});

describe('the Spanish catalogue', () => {
  it('has exactly the English key set', () => {
    expect(Object.keys(ES).sort()).toEqual(Object.keys(EN).sort());
  });

  it('never ships an empty sentence', () => {
    for (const [key, value] of Object.entries(ES)) {
      expect(value.trim(), key).not.toBe('');
    }
  });

  it('names the same placeholders as its English key', () => {
    for (const [key, value] of Object.entries(ES)) {
      const english = EN[key as keyof typeof EN];
      expect(placeholders(value), key).toEqual(placeholders(english));
    }
  });

  it('is what the non-renderer translator speaks', () => {
    expect(serverTranslator('es')({ key: 'sheet.deathSave.stable' })).toBe(
      'Estable',
    );
  });
});

function placeholders(value: string): string[] {
  return [...value.matchAll(/\{([^}]*)\}/g)].map((match) => match[1]).sort();
}
