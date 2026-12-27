import type { ClassChoice, FeatChoice, FeatureDetail, ItemDetail } from '../models/Character';
import { emptyCharacter } from './emptyCharacter';
import {
  characterHpBonus,
  equippedRefs,
  grownHp,
  hpBonusFor,
  hpWithBonus,
  ownedHpPerLevel,
} from './hpBonus';
import { ownedFeatRefs } from './ownedFeats';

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

const toughFeat = {
  ref: 'test/tough',
  name: 'Tough',
  category: 'general',
  prerequisites: [],
  hpPerLevel: 2,
} as FeatChoice;

const vest = { ref: 'test/vest', name: 'Vest', hpPerLevel: 1 } as ItemDetail;

describe('hit point bonus from feats and items', () => {
  const withTough = (level: number) => ({
    ...emptyCharacter('u', 'n'),
    classes: [{ class: 'test/fighter', level, subclass: null }],
    originFeats: [{ feat: 'test/tough', origin: 'background' as const }],
  });
  const perLevel = (target: ReturnType<typeof withTough>) =>
    ownedHpPerLevel([toughFeat], ownedFeatRefs(target), [vest], equippedRefs(target));

  it('gives a Human with Tough 2 at level 1 and 6 at level 3', () => {
    expect(characterHpBonus(withTough(1), [], [], perLevel(withTough(1)))).toBe(2);
    expect(characterHpBonus(withTough(3), [], [], perLevel(withTough(3)))).toBe(6);
  });

  it('adds Tough to Dwarven Toughness', () => {
    const dwarf = [feature(1, null)];

    expect(characterHpBonus(withTough(3), dwarf, [], perLevel(withTough(3)))).toBe(3 + 6);
  });

  it('counts an item only while it is equipped', () => {
    const base = withTough(2);
    const worn = { ...base, items: [{ item: 'test/vest', equipped: true }] } as typeof base;
    const packed = { ...base, items: [{ item: 'test/vest', equipped: false }] } as typeof base;

    expect(perLevel(worn)).toBe(3);
    expect(perLevel(packed)).toBe(2);
  });
});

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
