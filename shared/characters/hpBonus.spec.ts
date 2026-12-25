import type { ClassChoice, FeatureDetail } from '../models/Character';
import { emptyCharacter } from './emptyCharacter';
import { characterHpBonus, grownHp, hpBonusFor, hpWithBonus } from './hpBonus';

function feature(hpPerLevel: number, level: number | null): FeatureDetail {
  return { ref: 'test/f', name: 'F', description: '', level, grantedSpells: [], hpPerLevel };
}

function classWith(features: FeatureDetail[], subclassFeatures: FeatureDetail[]): ClassChoice {
  return {
    ref: 'test/sorcerer',
    features,
    subclasses: [{ ref: 'test/draconic', features: subclassFeatures }],
  } as unknown as ClassChoice;
}

describe('hit point bonus', () => {
  it('is the amount for each level of the owner', () => {
    expect(hpBonusFor(1, 5)).toBe(5);
    expect(hpBonusFor(0, 5)).toBe(0);
  });

  it('counts species traits at the character level and class traits at the class level', () => {
    const target = {
      ...emptyCharacter('u', 'n'),
      classes: [
        { class: 'test/sorcerer', level: 4, subclass: 'test/draconic' },
        { class: 'test/other', level: 2, subclass: null },
      ],
    };
    const sorcerer = classWith([], [feature(1, 3)]);

    expect(characterHpBonus(target, [feature(1, null)], [sorcerer])).toBe(6 + 4);
  });

  it('skips a feature whose level is not reached', () => {
    const target = {
      ...emptyCharacter('u', 'n'),
      classes: [{ class: 'test/sorcerer', level: 2, subclass: 'test/draconic' }],
    };

    expect(characterHpBonus(target, [], [classWith([], [feature(1, 3)])])).toBe(0);
  });

  it('records the bonus in the stored points only when there is one', () => {
    expect(hpWithBonus(10, 0, 2)).toEqual({ max: 10, current: 10, temp: 2 });
    expect(hpWithBonus(10, 3, 0)).toEqual({ max: 13, current: 13, temp: 0, maxBonus: 3 });
  });

  it('grows the maximum, the current points and the recorded bonus together', () => {
    const grown = grownHp({ max: 13, current: 9, temp: 1, maxBonus: 1 }, 8, 1);

    expect(grown).toEqual({ max: 22, current: 18, temp: 1, maxBonus: 2 });
  });
});
