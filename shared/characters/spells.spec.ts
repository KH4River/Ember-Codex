import type {
  CharacterCantrip,
  CharacterSpell,
  ClassChoice,
  ClassOptions,
  FeatureChoiceDetail,
  FeatureDetail,
  SubclassChoice,
} from '../models/Character';

import {
  buildSpellPlan,
  optionsWithSubclassSpells,
  projectSpellPicks,
  spellContentProblems,
  spellPlanProblems,
  spellbookPicks,
  spellcastingAbilityFor,
  syncSpells,
  withPreparedPool,
} from './spells';
import { expectedCount } from './featureChoices';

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
    { level: 1, maxPrepared: 4 },
    { level: 3, maxPrepared: 6 },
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
      components: 'V',
      description: null,
      dealsDamage: false,
      attackRoll: false,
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
      components: 'V, S',
      description: null,
      dealsDamage: false,
      attackRoll: false,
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
      components: 'V, S',
      description: null,
      dealsDamage: false,
      attackRoll: false,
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

const wizardChoice: FeatureChoiceDetail = {
  key: 'spellbook',
  kind: 'spellbook',
  choose: 6,
  counts: [
    { level: 1, count: 6 },
    { level: 2, count: 8 },
  ],
  options: [],
};

const wizardFeatures: FeatureDetail[] = [
  {
    ref: 'pack/wizard-spellcasting',
    name: 'Spellcasting',
    description: '',
    level: 1,
    grantedSpells: [],
    choices: [wizardChoice],
  },
];

const wizard: ClassChoice = {
  ...starPriest,
  ref: 'pack/wizard',
  name: 'Wizard',
  features: wizardFeatures,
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
  preparedCounts: [{ level: 1, maxPrepared: 2 }],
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
      components: 'V, S',
      description: null,
      dealsDamage: false,
      attackRoll: false,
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
  it('reads the prepared total the class level reached', () => {
    const plan = buildSpellPlan(starPriest, 1);

    expect(plan.cantripCap).toBe(3);
    expect(plan.preparedCap).toBe(4);
    expect(plan.maxSpellLevel).toBe(2);
    expect(plan.slots).toEqual([
      { level: 1, slotLevel: 1, count: 4 },
      { level: 1, slotLevel: 2, count: 2 },
    ]);
  });

  it('adds a casting subclass to a class with no progression', () => {
    const plan = buildSpellPlan(fighter, 1, spellblade);

    expect(plan.cantripCap).toBe(2);
    expect(plan.preparedCap).toBe(2);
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
    const plan = buildSpellPlan(starPriest, 3);

    expect(plan.preparedCap).toBe(6);
    expect(plan.slots).toEqual([{ level: 3, slotLevel: 2, count: 3 }]);
  });

  it('rejects more cantrips or prepared spells than the level allows', () => {
    const plan = buildSpellPlan(starPriest, 1);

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
    const plan = buildSpellPlan(starPriest, 1);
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
    const plan = buildSpellPlan(starPriest, 1);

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
    const plan = buildSpellPlan(starPriest, 1);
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

describe('feature spell picks', () => {
  const levelOf = (spell: string): number | undefined => {
    if (spell === 'pack/word-of-light') return 0;
    if (spell === 'pack/guiding-bolt') return 1;
    return undefined;
  };

  it('adds a granted cantrip by its level without raising the cantrip cap', () => {
    const plan = buildSpellPlan(starPriest, 1);
    const projected = projectSpellPicks(
      [
        {
          feature: 'pack/divine-order',
          spell: 'pack/word-of-light',
          kind: 'spell',
          class: 'pack/star-priest',
        },
      ],
      [],
      [],
      levelOf,
    );

    expect(projected.cantrips).toEqual([
      { spell: 'pack/word-of-light', class: 'pack/star-priest', granted: true },
    ]);
    expect(spellPlanProblems(plan, [], projected.cantrips, 'pack/star-priest')).toEqual([]);
  });

  it('does not count granted cantrips against the cap', () => {
    const plan = buildSpellPlan(starPriest, 1);
    const picks = plan.cantripCap + 1;
    const projected = projectSpellPicks(
      Array.from({ length: picks }, (_, index) => ({
        feature: 'pack/divine-order',
        spell: `pack/granted-${index}`,
        kind: 'spell' as const,
        class: 'pack/star-priest',
      })),
      [],
      [],
      () => 0,
    );

    expect(projected.cantrips).toHaveLength(picks);
    expect(spellPlanProblems(plan, [], projected.cantrips, 'pack/star-priest')).toEqual(
      [],
    );
  });

  it('keeps a projected granted spell through syncSpells when the cap is full', () => {
    const plan = buildSpellPlan(starPriest, 1);
    const granted: CharacterSpell = {
      spell: 'pack/granted-bolt',
      class: 'pack/star-priest',
      prepared: false,
      inSpellbook: false,
      granted: true,
    };
    const projected = projectSpellPicks(
      [
        {
          feature: 'pack/divine-order',
          spell: 'pack/granted-bolt',
          kind: 'spell',
          class: 'pack/star-priest',
        },
      ],
      [],
      [],
      () => 1,
    );
    const prepared = Array.from({ length: plan.preparedCap }, () =>
      spell('pack/guiding-bolt'),
    );
    const synced = syncSpells(
      plan,
      options,
      [...projected.spells, ...prepared],
      [],
      'pack/star-priest',
    );

    expect(projected.spells).toEqual([granted]);
    expect(synced.spells).toContainEqual(granted);
    expect(
      spellPlanProblems(plan, synced.spells, synced.cantrips, 'pack/star-priest'),
    ).toEqual([]);
  });

  it('adds a book pick unprepared and leaves a held row alone', () => {
    const projected = projectSpellPicks(
      [
        {
          feature: 'pack/wizard-spellcasting',
          spell: 'pack/guiding-bolt',
          kind: 'spellbook',
          class: 'pack/wizard',
        },
      ],
      [spell('pack/guiding-bolt', false, 'pack/wizard')],
      [],
      levelOf,
    );

    expect(projected.spells).toEqual([
      {
        spell: 'pack/guiding-bolt',
        class: 'pack/wizard',
        prepared: false,
        inSpellbook: true,
      },
    ]);
  });
});

describe('spellbook', () => {
  const bookRow = (prepared: boolean, inSpellbook: boolean): CharacterSpell => ({
    spell: 'pack/guiding-bolt',
    class: 'pack/wizard',
    prepared,
    inSpellbook,
  });

  it('tells a book class from one that prepares freely', () => {
    expect(buildSpellPlan(wizard, 1).spellbook).toBe(true);
    expect(buildSpellPlan(starPriest, 1).spellbook).toBe(false);
  });

  it('reads the book count the class level reached', () => {
    expect(expectedCount(wizardChoice, 1)).toBe(6);
    expect(expectedCount(wizardChoice, 2)).toBe(8);
  });

  it('warns when a prepared spell is not in the book', () => {
    expect(
      spellPlanProblems(
        buildSpellPlan(wizard, 1),
        [bookRow(true, false)],
        [],
        'pack/wizard',
      ),
    ).toEqual([
      'add "pack/guiding-bolt" to the Wizard spellbook before preparing it',
    ]);
  });

  it('keeps a book spell that is not prepared', () => {
    const synced = syncSpells(
      buildSpellPlan(wizard, 1),
      options,
      [bookRow(false, true)],
      [],
      'pack/wizard',
      ['pack/guiding-bolt'],
    );

    expect(synced.spells).toEqual([bookRow(false, true)]);
  });

  it('drops a prepared spell the book does not hold', () => {
    const local: ClassOptions = {
      ...options,
      spells: [
        ...options.spells,
        { ...options.spells[1], ref: 'pack/shield', name: 'Shield' },
      ],
    };
    const synced = syncSpells(
      buildSpellPlan(wizard, 1),
      local,
      [
        {
          spell: 'pack/shield',
          class: 'pack/wizard',
          prepared: true,
          inSpellbook: false,
        },
      ],
      [],
      'pack/wizard',
      ['pack/guiding-bolt'],
    );

    expect(synced.spells).toEqual([]);
  });

  it('keeps an imported prepared spell while the book is empty', () => {
    const synced = syncSpells(
      buildSpellPlan(wizard, 1),
      options,
      [bookRow(true, false)],
      [],
      'pack/wizard',
    );

    expect(synced.spells).toEqual([bookRow(true, false)]);
  });

  it('reads only the book picks, not another choice', () => {
    expect(
      spellbookPicks(
        [
          {
            feature: 'pack/wizard-spellcasting',
            choiceKey: 'spellbook',
            pickNo: 1,
            payload: { spell: 'pack/guiding-bolt' },
          },
          {
            feature: 'pack/wizard-spellcasting',
            choiceKey: 'book',
            pickNo: 1,
            payload: { spell: 'pack/fireball' },
          },
        ],
        wizardFeatures,
      ),
    ).toEqual(['pack/guiding-bolt']);
  });
});


describe('prepared pool', () => {
  const [wordOfLight, guidingBolt, fireball] = options.spells;
  const cleric: ClassOptions = {
    ...options,
    spells: [
      { ...wordOfLight, ref: 'pack/sacred-flame', name: 'Sacred Flame' },
      guidingBolt,
    ],
  };
  const bard: ClassOptions = {
    ...options,
    spells: [{ ...wordOfLight, ref: 'pack/mockery', name: 'Mockery' }, fireball],
    preparedPool: [{ level: 10, classRef: 'pack/cleric' }],
  };
  const lists = (ref: string): ClassOptions | undefined =>
    ref === 'pack/cleric' ? cleric : undefined;
  const refsAt = (level: number): string[] =>
    withPreparedPool(bard, level, lists).spells.map((spell) => spell.ref);

  it('keeps the class list below the pool level', () => {
    expect(refsAt(9)).toEqual(['pack/mockery', 'pack/fireball']);
  });

  it('adds the levelled spells of the pooled list from its level', () => {
    expect(refsAt(10)).toContain('pack/guiding-bolt');
  });

  it('leaves the pooled cantrips out, since only prepared spells widen', () => {
    expect(refsAt(10)).not.toContain('pack/sacred-flame');
  });

  it('offers a spell on both lists once, from the class list', () => {
    const both: ClassOptions = { ...cleric, spells: [fireball, guidingBolt] };
    const result = withPreparedPool(bard, 10, () => both).spells;
    expect(result.filter((spell) => spell.ref === 'pack/fireball')).toHaveLength(1);
  });

  it('skips a pooled class whose list is not installed', () => {
    expect(withPreparedPool(bard, 10, () => undefined)).toEqual(bard);
  });

  it('is the same options object when no pool applies', () => {
    expect(withPreparedPool(options, 10, lists)).toBe(options);
  });

  it('lets syncSpells keep a pooled spell once the list is widened', () => {
    const plan = buildSpellPlan(starPriest, 3);
    const rows: CharacterSpell[] = [
      { spell: 'pack/guiding-bolt', class: starPriest.ref, prepared: true, inSpellbook: false },
    ];
    const kept = syncSpells(plan, withPreparedPool(bard, 10, lists), rows, [], starPriest.ref);
    expect(kept.spells.map((row) => row.spell)).toEqual(['pack/guiding-bolt']);
    const dropped = syncSpells(plan, withPreparedPool(bard, 9, lists), rows, [], starPriest.ref);
    expect(dropped.spells).toEqual([]);
  });
});
