import type {
  CharacterAsiBonus,
  CharacterGrantPick,
  ClassChoice,
  ClassOptions,
} from '../models/Character';

import {
  buildGrantPlan,
  featCategoriesFor,
  grantContentProblems,
  grantPlanProblems,
  syncGrants,
} from './grants';

const fighter: ClassChoice = {
  ref: 'pack/fighter',
  name: 'Fighter',
  hitDie: 10,
  savingThrows: ['STR', 'CON'],
  skills: [],
  tools: [],
  skillChoice: null,
  toolChoice: null,
  subclasses: [],
  grantSlots: [
    { level: 1, kind: 'fighting_style', opens: 1 },
    { level: 1, kind: 'weapon_mastery', opens: 2 },
    { level: 4, kind: 'asi_or_feat', opens: 1 },
  ],
  cantripCounts: [],
  preparedCounts: [],
  spellSlots: [],
  slotRecovery: null,
  masteryCategories: [],
  armourTypes: [],
  multiclassPrereqs: [],
  spellcastingAbility: null,
  castingProgression: 'none',
  weaponCategories: [],
  features: [],
};

const classes = [{ class: 'pack/fighter', level: 4 }];

function pick(overrides: Partial<CharacterGrantPick> = {}): CharacterGrantPick {
  return {
    class: 'pack/fighter',
    level: 1,
    kind: 'fighting_style',
    pickNo: 1,
    feat: 'pack/dueling',
    item: null,
    ...overrides,
  };
}

function asiPick(): CharacterGrantPick {
  return pick({ level: 4, kind: 'asi_or_feat', feat: null, item: null });
}

function bonus(ability: CharacterAsiBonus['ability'], amount: number): CharacterAsiBonus {
  return { class: 'pack/fighter', level: 4, pickNo: 1, ability, bonus: amount };
}

describe('grant plan', () => {
  it('offers General and Origin feats for an ability score improvement', () => {
    expect(featCategoriesFor('asi_or_feat')).toEqual(['general', 'origin']);
    expect(featCategoriesFor('epic_boon')).toEqual(['epic_boon']);
    expect(featCategoriesFor('fighting_style')).toEqual(['fighting_style']);
    expect(featCategoriesFor('weapon_mastery')).toEqual([]);
  });

  it('opens one slot per pick the class level has reached', () => {
    expect(buildGrantPlan(classes, [fighter]).map((slot) => `${slot.kind}:${slot.pickNo}`)).toEqual([
      'fighting_style:1',
      'weapon_mastery:1',
      'weapon_mastery:2',
      'asi_or_feat:1',
    ]);
    expect(buildGrantPlan([{ class: 'pack/fighter', level: 1 }], [fighter])).toHaveLength(3);
  });

  it('ignores a class the library does not have', () => {
    expect(buildGrantPlan([{ class: 'missing/wizard', level: 4 }], [fighter])).toEqual([]);
  });

  it('names each group of missing picks once, in plan order', () => {
    const problems = grantPlanProblems(
      buildGrantPlan(classes, [fighter]),
      [pick()],
      [],
    );

    expect(problems).toEqual([
      'choose 2 weapon mastery picks at Fighter level 1',
      'choose an ability score improvement or a feat at Fighter level 4',
    ]);
  });

  it('does not ask for missing picks when the file is only being checked', () => {
    expect(
      grantPlanProblems(buildGrantPlan(classes, [fighter]), [pick()], [], false),
    ).toEqual([]);
  });

  it('rejects a pick that no slot opens', () => {
    const problems = grantPlanProblems(
      buildGrantPlan([{ class: 'pack/fighter', level: 3 }], [fighter]),
      [pick({ level: 4, kind: 'asi_or_feat', feat: null })],
      [],
    );

    expect(problems).toContain(
      'replace the ability score improvement or feat pick at class level 4, which no slot opens',
    );
  });

  it('requires exactly one ASI branch or feat branch', () => {
    const plan = buildGrantPlan(classes, [fighter]);

    expect(grantPlanProblems(plan, [asiPick()], [])).toContain(
      'choose an ability score improvement or a feat at Fighter level 4',
    );
    expect(grantPlanProblems(plan, [asiPick()], [bonus('STR', 2)])).toEqual(
      expect.arrayContaining([
        'choose 1 fighting style pick at Fighter level 1',
        'choose 2 weapon mastery picks at Fighter level 1',
      ]),
    );
    expect(
      grantPlanProblems(
        plan,
        [asiPick(), pick({ level: 4, kind: 'asi_or_feat', feat: 'pack/tough' })],
        [bonus('STR', 2)],
      ),
    ).toContain('choose only one of a feat and ability bonuses at Fighter level 4');
  });

  it('rejects ASI bonuses that do not add up to two distinct points', () => {
    const plan = buildGrantPlan(classes, [fighter]);

    expect(grantPlanProblems(plan, [asiPick()], [bonus('STR', 1)])).toContain(
      'make the ability bonuses total 2 at Fighter level 4',
    );
    expect(
      grantPlanProblems(plan, [asiPick()], [bonus('STR', 2), bonus('STR', 2)]),
    ).toEqual(
      expect.arrayContaining([
        'use a different ability for each bonus at Fighter level 4',
      ]),
    );
  });

  it('takes the same feat only once', () => {
    const plan = buildGrantPlan(classes, [fighter]);
    const problems = grantPlanProblems(
      plan,
      [pick(), pick({ level: 4, kind: 'asi_or_feat', feat: 'pack/dueling' })],
      [],
    );

    expect(problems.some((problem) => problem.startsWith('take feat "pack/dueling" only once'))).toBe(
      true,
    );
  });

  it('keeps legal picks and drops the pick and bonuses a lower level closes', () => {
    const plan = buildGrantPlan([{ class: 'pack/fighter', level: 3 }], [fighter]);
    const picks = [
      pick(),
      asiPick(),
      pick({ kind: 'weapon_mastery', pickNo: 1, feat: null, item: 'pack/longsword' }),
    ];
    const synced = syncGrants(plan, picks, [bonus('STR', 2)]);

    expect(synced.grantPicks).toEqual([picks[0], picks[2]]);
    expect(synced.asiBonuses).toEqual([]);
  });
});

describe('grant content problems', () => {
  const options: ClassOptions = {
    feats: [
      {
        ref: 'pack/alert',
        name: 'Alert',
        category: 'general',
        prerequisites: [{ ability: 'DEX', minScore: 13 }],
      },
    ],
    spells: [],
    weapons: [
      {
        ref: 'pack/longsword',
        name: 'Longsword',
        category: 'martial_melee',
        damageDice: '1d8',
        damageType: 'slashing',
        properties: ['versatile'],
        mastery: 'sap',
      },
    ],
  };

  it('rejects a feat whose ability gate the scores do not meet', () => {
    const problems = grantContentProblems(
      [pick({ level: 4, kind: 'asi_or_feat', feat: 'pack/alert' })],
      new Map([['pack/fighter', options]]),
      { STR: 10, DEX: 12, CON: 10, INT: 10, WIS: 10, CHA: 10 },
    );

    expect(problems).toEqual([
      'raise DEX to 13 for feat "pack/alert", or choose another (currently 12)',
    ]);
  });

  it('rejects a weapon outside the class mastery categories', () => {
    const problems = grantContentProblems(
      [pick({ kind: 'weapon_mastery', feat: null, item: 'pack/dagger' })],
      new Map([['pack/fighter', options]]),
      { STR: 10, DEX: 10, CON: 10, INT: 10, WIS: 10, CHA: 10 },
    );

    expect(problems).toEqual([
      'choose a mastery weapon for class "pack/fighter" instead of "pack/dagger"',
    ]);
  });

  it('accepts an eligible weapon and a met gate', () => {
    const problems = grantContentProblems(
      [
        pick({ kind: 'weapon_mastery', feat: null, item: 'pack/longsword' }),
        pick({ level: 4, kind: 'asi_or_feat', feat: 'pack/alert' }),
      ],
      new Map([['pack/fighter', options]]),
      { STR: 10, DEX: 14, CON: 10, INT: 10, WIS: 10, CHA: 10 },
    );

    expect(problems).toEqual([]);
  });
});
