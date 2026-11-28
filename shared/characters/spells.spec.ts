import type {
  CharacterCantrip,
  CharacterSpell,
  ClassChoice,
  ClassOptions,
  SubclassChoice,
} from '../models/Character';

import {
  buildSpellPlan,
  optionsWithSubclassSpells,
  spellContentProblems,
  spellPlanProblems,
  spellcastingAbilityFor,
  syncSpells,
} from './spells';

const starPriest: ClassChoice = {
  ref: 'pack/star-priest',
  name: 'Star Priest',
  hitDie: 8,
  savingThrows: ['CON', 'WIS'],
  skills: [],
  tools: [],
  skillChoice: null,
  toolChoice: null,
  subclasses: [],
  grantSlots: [],
  cantripCounts: [
    { level: 1, count: 3 },
    { level: 10, count: 4 },
  ],
  preparedCounts: [
    { level: 1, spellLevel: 1, maxPrepared: 4 },
    { level: 3, spellLevel: 2, maxPrepared: 6 },
  ],
  spellSlots: [
    { level: 1, slotLevel: 1, count: 4 },
    { level: 1, slotLevel: 2, count: 2 },
    { level: 3, slotLevel: 2, count: 3 },
  ],
  slotRecovery: 'long_rest',
  masteryCategories: [],
  armourTypes: [],
  multiclassPrereqs: [],
  spellcastingAbility: 'WIS',
  castingProgression: 'full',
  weaponCategories: [],
  features: [],
};

const options: ClassOptions = {
  feats: [],
  weapons: [],
  spells: [
    {
      ref: 'pack/word-of-light',
      name: 'Word of Light',
      level: 0,
      school: 'evocation',
      ritual: false,
      concentration: false,
      castingTime: '1 action',
      range: '30 feet',
      duration: '1 round',
    },
    {
      ref: 'pack/guiding-bolt',
      name: 'Guiding Bolt',
      level: 1,
      school: 'evocation',
      ritual: false,
      concentration: false,
      castingTime: '1 action',
      range: '120 feet',
      duration: '1 round',
    },
    {
      ref: 'pack/fireball',
      name: 'Fireball',
      level: 3,
      school: 'evocation',
      ritual: false,
      concentration: false,
      castingTime: '1 action',
      range: '150 feet',
      duration: 'Instantaneous',
    },
  ],
};

const fighter: ClassChoice = {
  ...starPriest,
  ref: 'pack/fighter',
  name: 'Fighter',
  cantripCounts: [],
  preparedCounts: [],
  spellSlots: [],
  spellcastingAbility: null,
  castingProgression: 'none',
  weaponCategories: [],
  features: [],
};

const spellblade: SubclassChoice = {
  ref: 'pack/spellblade',
  name: 'Spellblade',
  unlockLevel: 1,
  skills: [],
  tools: [],
  grantedSpells: [],
  spellcastingAbility: 'INT',
  cantripCounts: [{ level: 1, count: 2 }],
  preparedCounts: [{ level: 1, spellLevel: 1, maxPrepared: 2 }],
  spellSlots: [{ level: 1, slotLevel: 1, count: 2 }],
  spells: [
    {
      ref: 'pack/shield',
      name: 'Shield',
      level: 1,
      school: 'abjuration',
      ritual: false,
      concentration: false,
      castingTime: '1 reaction',
      range: 'Self',
      duration: '1 round',
    },
  ],
  features: [],
  armourTypes: [],
};

function cantrip(ref: string, classRef = 'pack/star-priest'): CharacterCantrip {
  return { spell: ref, class: classRef };
}

function spell(
  ref: string,
  prepared = true,
  classRef = 'pack/star-priest',
): CharacterSpell {
  return { spell: ref, class: classRef, prepared, inSpellbook: prepared };
}

describe('spell plan', () => {
  it('reads the caps at the class level reached and adds the casting modifier', () => {
    const plan = buildSpellPlan(starPriest, 1, 2);

    expect(plan.cantripCap).toBe(3);
    expect(plan.preparedCap).toBe(6);
    expect(plan.maxSpellLevel).toBe(2);
    expect(plan.slots).toEqual([
      { level: 1, slotLevel: 1, count: 4 },
      { level: 1, slotLevel: 2, count: 2 },
    ]);
  });

  it('adds a casting subclass to a class with no progression', () => {
    const plan = buildSpellPlan(fighter, 1, 2, spellblade);

    expect(plan.cantripCap).toBe(2);
    expect(plan.preparedCap).toBe(4);
    expect(plan.maxSpellLevel).toBe(1);
    expect(plan.slots).toEqual([{ level: 1, slotLevel: 1, count: 2 }]);
  });

  it('keeps the class ability when the subclass only adds spells', () => {
    expect(spellcastingAbilityFor(starPriest, spellblade)).toBe('WIS');
    expect(spellcastingAbilityFor(fighter, spellblade)).toBe('INT');
    expect(spellcastingAbilityFor(fighter, undefined)).toBeNull();
  });

  it('adds the subclass list without duplicating a class spell', () => {
    const merged = optionsWithSubclassSpells(options, {
      ...spellblade,
      spells: [...spellblade.spells, options.spells[1]],
    });

    expect(merged.spells.map((spell) => spell.ref)).toEqual([
      'pack/word-of-light',
      'pack/guiding-bolt',
      'pack/fireball',
      'pack/shield',
    ]);
  });

  it('moves to the next row when the class level reaches it', () => {
    const plan = buildSpellPlan(starPriest, 3, 2);

    expect(plan.preparedCap).toBe(8);
    expect(plan.slots).toEqual([{ level: 3, slotLevel: 2, count: 3 }]);
  });

  it('rejects more cantrips or prepared spells than the level allows', () => {
    const plan = buildSpellPlan(starPriest, 1, 0);

    expect(
      spellPlanProblems(
        plan,
        [spell('pack/guiding-bolt'), spell('pack/fireball'), spell('pack/fireball')],
        [
          cantrip('pack/word-of-light'),
          cantrip('pack/word-of-light'),
          cantrip('pack/word-of-light'),
          cantrip('pack/word-of-light'),
        ],
        'pack/star-priest',
      ),
    ).toEqual([
      'keep at most 3 Star Priest cantrips (currently 4)',
    ]);
  });

  it('rejects a cantrip that is not a cantrip and a spell above the slot level', () => {
    const plan = buildSpellPlan(starPriest, 1, 0);
    const problems = spellContentProblems(
      plan,
      [spell('pack/word-of-light'), spell('pack/fireball')],
      [cantrip('pack/guiding-bolt'), cantrip('pack/missing')],
      'pack/star-priest',
      options,
    );

    expect(problems).toEqual([
      'use a cantrip in the Star Priest cantrip slot instead of "pack/guiding-bolt"',
      'choose a Star Priest cantrip instead of "pack/missing", which the class does not list',
      'prepare a leveled spell instead of cantrip "pack/word-of-light"',
      'choose a Star Priest spell of level 2 or lower instead of "pack/fireball"',
    ]);
  });

  it('ignores rows for another class', () => {
    const plan = buildSpellPlan(starPriest, 1, 0);

    expect(
      spellPlanProblems(
        plan,
        [spell('pack/fireball', true, 'pack/other')],
        [cantrip('pack/word-of-light', 'pack/other')],
        'pack/star-priest',
      ),
    ).toEqual([]);
  });

  it('keeps legal rows and drops the ones the level or cap closes', () => {
    const plan = buildSpellPlan(starPriest, 1, 0);
    const synced = syncSpells(
      plan,
      options,
      [
        spell('pack/guiding-bolt'),
        spell('pack/fireball'),
        spell('pack/guiding-bolt', true, 'pack/other'),
      ],
      [
        cantrip('pack/word-of-light'),
        cantrip('pack/guiding-bolt'),
        cantrip('pack/word-of-light', 'pack/other'),
      ],
      'pack/star-priest',
    );

    expect(synced.spells).toEqual([
      spell('pack/guiding-bolt', true, 'pack/other'),
      spell('pack/guiding-bolt'),
    ]);
    expect(synced.cantrips).toEqual([
      cantrip('pack/word-of-light', 'pack/other'),
      cantrip('pack/word-of-light'),
    ]);
  });
});
