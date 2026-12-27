import type { PackClass, PackFeature, PackFile } from '../models/ContentPack';

import { SRD_PACK_JSON } from './srdPack';
import { SRD_PACK_ES_JSON } from './srdPackEs';

const EDITIONS: [string, string][] = [
  ['English', SRD_PACK_JSON],
  ['Spanish', SRD_PACK_ES_JSON],
];

function classOf(json: string, key: string): PackClass {
  const pack = JSON.parse(json) as PackFile;
  return pack.classes!.find((row) => row.key === key)!;
}

function featureOf(json: string, className: string, featureKey: string): PackFeature {
  return classOf(json, className).features!.find((row) => row.key === featureKey)!;
}

const SCHOLAR_SKILLS = ['arcana', 'history', 'investigation', 'medicine', 'nature', 'religion'];
const BARBARIAN_SKILLS = [
  'animal-handling', 'athletics', 'intimidation', 'nature', 'perception', 'survival',
];

describe.each(EDITIONS)('class rules in the %s SRD pack', (_edition, json) => {
  it.each(['paladin', 'ranger', 'rogue'])(
    'opens two Weapon Mastery picks at level 1 for the %s',
    (className) => {
      const grants = classOf(json, className).grants!;
      expect(grants.filter((grant) => grant.kind === 'weapon_mastery')).toEqual([
        { level: 1, kind: 'weapon_mastery', opens: 2 },
      ]);
    },
  );

  it('lets the Barbarian pick one more skill from the class list at level 3', () => {
    const feature = featureOf(json, 'barbarian', 'barbarian-primal-knowledge');
    expect(feature.choices).toEqual([
      {
        key: 'skill',
        kind: 'skill',
        choose: 1,
        options: BARBARIAN_SKILLS.map((skill) => ({ skill })),
      },
    ]);
  });

  it('asks the Bard for two Expertise skills at level 2 and four at level 9', () => {
    const feature = featureOf(json, 'bard', 'bard-expertise');
    expect(feature.choices).toEqual([
      {
        key: 'expertise',
        kind: 'skill_expertise',
        choose: 2,
        counts: [
          { level: 2, count: 2 },
          { level: 9, count: 4 },
        ],
      },
    ]);
  });

  it('asks the Ranger for two Expertise skills at level 9', () => {
    const feature = featureOf(json, 'ranger', 'ranger-expertise');
    expect(feature.choices).toEqual([
      { key: 'expertise', kind: 'skill_expertise', choose: 2 },
    ]);
  });

  it('asks the Ranger for one Expertise skill and two languages with Deft Explorer', () => {
    const feature = featureOf(json, 'ranger', 'ranger-deft-explorer');
    expect(feature.choices).toEqual([
      { key: 'expertise', kind: 'skill_expertise', choose: 1 },
      { key: 'language', kind: 'language', choose: 2 },
    ]);
  });

  it('limits the Wizard Scholar to the six listed skills', () => {
    const feature = featureOf(json, 'wizard', 'wizard-scholar');
    expect(feature.choices).toEqual([
      {
        key: 'expertise',
        kind: 'skill_expertise',
        choose: 1,
        options: SCHOLAR_SKILLS.map((skill) => ({ skill })),
      },
    ]);
  });
  it('limits the Monk to Simple weapons and Martial weapons with the Light property', () => {
    expect(classOf(json, 'monk').masteryRequirements).toEqual([
      { category: 'martial_melee', properties: ['light'] },
      { category: 'martial_ranged', properties: ['light'] },
    ]);
  });

  it('limits the Rogue to Simple weapons and Martial weapons with Finesse or Light', () => {
    expect(classOf(json, 'rogue').masteryRequirements).toEqual([
      { category: 'martial_melee', properties: ['finesse', 'light'] },
      { category: 'martial_ranged', properties: ['finesse', 'light'] },
    ]);
  });

  it('adds one hit point per Sorcerer level with Draconic Resilience', () => {
    const subclass = classOf(json, 'sorcerer').subclasses!.find(
      (row) => row.key === 'draconic-sorcery',
    )!;
    const feature = subclass.features!.find(
      (row) => row.key === 'draconic-sorcery-draconic-resilience',
    )!;
    expect(feature.effects![0]!.hpMaxPerLevel).toBe(1);
  });

  it('adds one hit point per level with Dwarven Toughness', () => {
    const pack = JSON.parse(json) as PackFile;
    const dwarf = pack.species!.find((row) => row.key === 'dwarf')!;
    const feature = dwarf.features!.find((row) => row.key === 'dwarf-dwarven-toughness')!;
    expect(feature.effects).toEqual([
      expect.objectContaining({ baseValue: 0, hpMaxPerLevel: 1 }),
    ]);
  });

  it('gives the Draconic Sorcerer 10 + DEX + CHA without armour, a shield allowed', () => {
    const sorcerer = classOf(json, 'sorcerer');
    const subclass = sorcerer.subclasses!.find((row) => row.key === 'draconic-sorcery')!;
    const feature = subclass.features!.find(
      (row) => row.key === 'draconic-sorcery-draconic-resilience',
    )!;
    expect(feature.effects).toHaveLength(1);
    expect(feature.effects![0]!.armourClass).toEqual({
      kind: 'formula',
      base: 10,
      abilities: ['DEX', 'CHA'],
      requiresNoArmour: true,
      requiresNoShield: false,
    });
  });

  it('lets the Druid cast Find Familiar for a Wild Shape use or a first-level slot', () => {
    const feature = featureOf(json, 'druid', 'druid-wild-companion');
    const costs = feature.actions!.map((action) => ({
      activation: action.activation,
      costs: action.costs,
    }));
    expect(costs).toEqual([
      { activation: 'action', costs: [{ kind: 'resource', resource: 'wild-shape', amount: 1 }] },
      { activation: 'action', costs: [{ kind: 'spell_slot', level: 1, amount: 1 }] },
    ]);
  });
});
