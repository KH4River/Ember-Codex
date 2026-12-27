import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import type {
  Character,
  ClassChoice,
  ClassOptions,
  FeatChoice,
  FeatureDetail,
} from '../models/Character';
import { characterFixture } from '../testing/character-fixture';
import { FIXTURE_SQL } from '../testing/pack-fixture';
import { NodeSqlitePort } from '../testing/node-sqlite.port';

import { emptyCharacter } from './emptyCharacter';
import {
  applyLevelUp,
  levelUpGrants,
  levelUpHpBonusGain,
  levelUpSpells,
  planLevelUp,
} from './levelUp';
import { saveCharacter } from './saveCharacter';

const tough: FeatChoice = {
  ref: 'test/tough',
  name: 'Tough',
  category: 'general',
  prerequisites: [],
};

const alert: FeatChoice = {
  ref: 'test/alert',
  name: 'Alert',
  category: 'general',
  prerequisites: [{ ability: 'DEX', minScore: 13 }],
};

const dueling: FeatChoice = {
  ref: 'test/dueling',
  name: 'Dueling',
  category: 'fighting_style',
  prerequisites: [],
};

const options: ClassOptions = {
  feats: [tough, alert, dueling],
  spells: [],
  weapons: [],
  invocations: [],
};

function classChoice(overrides: Partial<ClassChoice> = {}): ClassChoice {
  return {
    ref: 'test/fighter',
    name: 'Fighter',
    hitDie: 10,
    savingThrows: ['STR', 'CON'],
    skills: [],
    tools: [],
    skillChoice: null,
    toolChoice: null,
    subclasses: [],
    grantSlots: [],
    cantripCounts: [],
    preparedCounts: [],
    spellSlots: [],
    slotRecovery: null,
    masteryCategories: [],
    weaponCategories: [],
    armourTypes: [],
    multiclassPrereqs: [],
    spellcastingAbility: null,
    castingProgression: 'none',
    features: [],
    ...overrides,
  };
}

const champion = {
  ref: 'test/champion',
  name: 'Champion',
  unlockLevel: 3,
  skills: [],
  tools: [],
  grantedSpells: [],
  spellcastingAbility: null,
  cantripCounts: [],
  preparedCounts: [],
  spellSlots: [],
  spells: [],
  features: [],
};

function featureWithHp(hpPerLevel: number, level: number | null = null): FeatureDetail {
  return {
    ref: 'test/toughness',
    name: 'Toughness',
    description: '',
    level,
    grantedSpells: [],
    hpPerLevel,
  };
}

function character(overrides: Partial<Character> = {}): Character {
  return {
    ...emptyCharacter('test-uuid', 'Tester'),
    ...overrides,
  };
}

function withAbility(base: Character, ability: 'CON' | 'DEX', score: number): Character {
  return {
    ...base,
    abilities: base.abilities.map((entry) => {
      if (entry.ability !== ability) return entry;
      return { ...entry, base: score };
    }),
  };
}

describe('level-up hit points', () => {
  it('fixed hit points are half the die plus one plus CON, minimum 1', () => {
    const plain = classChoice();
    const target = withAbility(
      character({ classes: [{ class: plain.ref, level: 1, subclass: null }] }),
      'CON',
      14,
    );
    const plan = planLevelUp(target, plain, null, options);

    expect(plan.hitPoints.fixed).toBe(8);
    expect(applyLevelUp(target, plan).hp.max).toBe(target.hp.max + 8);
  });

  it('a species feature that adds hit points each level adds one more at the new level', () => {
    const plain = classChoice();
    const toughness = featureWithHp(1);
    const target = withAbility(
      character({ classes: [{ class: plain.ref, level: 1, subclass: null }] }),
      'CON',
      14,
    );
    const stored = { ...target, hp: { max: 13, current: 13, temp: 0, maxBonus: 1 } };
    const plan = planLevelUp(target, plain, null, options, [plain], undefined, {}, {
      speciesFeatures: [toughness],
      feats: [],
      items: [],
    });
    const next = applyLevelUp(stored, plan);

    expect(plan.hpBonusGain).toBe(1);
    expect(next.hp).toEqual({ max: 22, current: 22, temp: 0, maxBonus: 2 });
  });

  it('a subclass feature counts from the level it is reached', () => {
    const plain = classChoice({
      subclasses: [{ ...champion, features: [featureWithHp(1, 3)] }],
    });
    const target = character({ classes: [{ class: plain.ref, level: 2, subclass: champion.ref }] });
    const plan = planLevelUp(target, plain, plain.subclasses[0] ?? null, options);

    expect(plan.hpBonusGain).toBe(3);
  });

  it('a rolled gain is the roll plus CON, never below 1', () => {
    const plain = classChoice();
    const target = withAbility(
      character({
        classes: [{ class: plain.ref, level: 1, subclass: null }],
        rules: { ...emptyCharacter('x').rules, hpType: 'rolled' },
      }),
      'CON',
      14,
    );
    const plan = planLevelUp(target, plain, null, options);

    expect(plan.hitPoints.rolled(7)).toBe(9);
    expect(plan.hitPoints.rolled(1)).toBe(3);
    expect(applyLevelUp(target, plan, { hpRoll: 7 }).hp.max).toBe(target.hp.max + 9);
  });

  it('a CON penalty cannot turn a level gain negative', () => {
    const plain = classChoice();
    const target = withAbility(
      character({
        classes: [{ class: plain.ref, level: 1, subclass: null }],
        rules: { ...emptyCharacter('x').rules, hpType: 'rolled' },
      }),
      'CON',
      1,
    );
    const plan = planLevelUp(target, plain, null, options);

    expect(plan.hitPoints.fixed).toBe(1);
    expect(plan.hitPoints.rolled(1)).toBe(1);
  });
});

describe('level-up refusal at 20', () => {
  it('refuses to raise a character that is already level 20', () => {
    const plain = classChoice();
    const target = character({ classes: [{ class: plain.ref, level: 20, subclass: null }] });
    const plan = planLevelUp(target, plain, null, options);

    expect(plan.problems).toContain('a character cannot rise above level 20');
    expect(() => applyLevelUp(target, plan)).toThrow(/cannot rise above level 20/);
  });
});

describe('level-up subclass unlock', () => {
  const fighter = classChoice({ subclasses: [champion] });

  it('makes the subclass mandatory when the new level reaches the unlock level', () => {
    const target = character({ classes: [{ class: fighter.ref, level: 2, subclass: null }] });
    const plan = planLevelUp(target, fighter, null, options);

    expect(plan.subclass?.required).toBe(true);
    expect(plan.subclass?.choices.map((choice) => choice.ref)).toEqual(['test/champion']);
    expect(() => applyLevelUp(target, plan)).toThrow(/choose a subclass for Fighter at level 3/);
  });

  it('stores the subclass chosen during the level-up', () => {
    const target = character({ classes: [{ class: fighter.ref, level: 2, subclass: null }] });
    const plan = planLevelUp(target, fighter, champion, options);
    const next = applyLevelUp(target, plan, { subclass: 'test/champion' });

    expect(next.classes[0]?.subclass).toBe('test/champion');
  });
});

describe('level-up ability score improvement', () => {
  const fighter = classChoice({
    grantSlots: [{ level: 4, kind: 'asi_or_feat', opens: 1 }],
  });

  it('offers only the feats the character qualifies for', () => {
    const target = character({ classes: [{ class: fighter.ref, level: 3, subclass: null }] });
    const plan = planLevelUp(target, fighter, null, options);

    expect(plan.asi.required).toBe(true);
    expect(plan.asi.featPool.map((feat) => feat.ref)).toEqual(['test/tough']);
  });

  it('records +2 to one score in asiBonuses', () => {
    const target = character({ classes: [{ class: fighter.ref, level: 3, subclass: null }] });
    const plan = planLevelUp(target, fighter, null, options);
    const next = applyLevelUp(target, plan, {
      asi: { kind: 'bonuses', bonuses: [{ ability: 'STR', bonus: 2 }] },
    });

    expect(next.asiBonuses).toContainEqual({
      class: fighter.ref,
      level: 4,
      pickNo: 1,
      ability: 'STR',
      bonus: 2,
    });
  });

  it('refuses an increase that would carry a score above 20', () => {
    const target = character({
      classes: [{ class: fighter.ref, level: 3, subclass: null }],
      abilities: [{ ability: 'STR', base: 19, proficient: true }],
    });
    const plan = planLevelUp(target, fighter, null, options);

    expect(() =>
      applyLevelUp(target, plan, {
        asi: { kind: 'bonuses', bonuses: [{ ability: 'STR', bonus: 2 }] },
      }),
    ).toThrow('above 20');
  });

  it('records +1 to two different scores in asiBonuses', () => {
    const target = character({ classes: [{ class: fighter.ref, level: 3, subclass: null }] });
    const plan = planLevelUp(target, fighter, null, options);
    const next = applyLevelUp(target, plan, {
      asi: {
        kind: 'bonuses',
        bonuses: [
          { ability: 'STR', bonus: 1 },
          { ability: 'DEX', bonus: 1 },
        ],
      },
    });

    expect(next.asiBonuses).toHaveLength(2);
  });

  it('rejects an ability shape creation would refuse', () => {
    const target = character({ classes: [{ class: fighter.ref, level: 3, subclass: null }] });
    const plan = planLevelUp(target, fighter, null, options);

    expect(() =>
      applyLevelUp(target, plan, {
        asi: {
          kind: 'bonuses',
          bonuses: [
            { ability: 'STR', bonus: 1 },
            { ability: 'DEX', bonus: 1 },
            { ability: 'CON', bonus: 1 },
          ],
        },
      }),
    ).toThrow(/increase one ability by 2 or two abilities by 1/);
  });

  it('gives 2 for every character level when the feat taken is Tough', () => {
    const target = character({ classes: [{ class: fighter.ref, level: 3, subclass: null }] });
    const toughWithHp = { ...tough, hpPerLevel: 2 };
    const plan = planLevelUp(target, fighter, null, options, [fighter], undefined, {}, {
      speciesFeatures: [],
      feats: [toughWithHp],
      items: [],
    });
    const next = applyLevelUp(target, plan, { asi: { kind: 'feat', feat: 'test/tough' } });

    expect(plan.hpBonusGain).toBe(0);
    expect(levelUpHpBonusGain(target, plan, { asi: { kind: 'feat', feat: 'test/tough' } })).toBe(8);
    expect(next.hp.maxBonus).toBe(8);
    expect(next.hp.max).toBe(target.hp.max + plan.hitPoints.fixed + 8);
  });

  it('records a feat pick in grantPicks', () => {
    const target = character({ classes: [{ class: fighter.ref, level: 3, subclass: null }] });
    const plan = planLevelUp(target, fighter, null, options);
    const next = applyLevelUp(target, plan, {
      asi: { kind: 'feat', feat: 'test/tough' },
    });

    expect(next.grantPicks).toContainEqual({
      class: fighter.ref,
      level: 4,
      kind: 'asi_or_feat',
      pickNo: 1,
      feat: 'test/tough',
      item: null,
    });
    expect(next.asiBonuses).toEqual([]);
  });

  it('rejects a feat outside the legal pool', () => {
    const target = character({ classes: [{ class: fighter.ref, level: 3, subclass: null }] });
    const plan = planLevelUp(target, fighter, null, options);

    expect(() =>
      applyLevelUp(target, plan, { asi: { kind: 'feat', feat: 'test/alert' } }),
    ).toThrow(/not a legal feat/);
  });
});

describe('level-up grant picks', () => {
  const fighter = classChoice({
    grantSlots: [{ level: 2, kind: 'fighting_style', opens: 1 }],
  });

  it('turns the new level slot into a grant pick', () => {
    const target = character({ classes: [{ class: fighter.ref, level: 1, subclass: null }] });
    const plan = planLevelUp(target, fighter, null, options);
    const next = applyLevelUp(target, plan, {
      grants: [{ kind: 'fighting_style', pickNo: 1, feat: 'test/dueling' }],
    });

    expect(next.grantPicks).toContainEqual({
      class: fighter.ref,
      level: 2,
      kind: 'fighting_style',
      pickNo: 1,
      feat: 'test/dueling',
      item: null,
    });
  });

  it('refuses to drop a slot the content can fill', () => {
    const target = character({ classes: [{ class: fighter.ref, level: 1, subclass: null }] });
    const plan = planLevelUp(target, fighter, null, options);

    expect(() => applyLevelUp(target, plan)).toThrow(/choose fighting style/);
  });

  it('leaves a slot the content cannot fill open and named', () => {
    const empty = classChoice({
      grantSlots: [{ level: 2, kind: 'weapon_mastery', opens: 1 }],
    });
    const target = character({ classes: [{ class: empty.ref, level: 1, subclass: null }] });
    const plan = planLevelUp(target, empty, null, options);
    const next = applyLevelUp(target, plan);

    expect(plan.grantSlots.map((slot) => slot.kind)).toEqual(['weapon_mastery']);
    expect(next.grantPicks).toEqual([]);
  });
});

describe('what a level adds', () => {
  const slot = { level: 4, pickNo: 1, feat: null, item: null };
  const fighter = classChoice({ grantSlots: [{ level: 4, kind: 'asi_or_feat', opens: 1 }] });
  const target = character({ classes: [{ class: fighter.ref, level: 3, subclass: null }] });
  const plan = planLevelUp(target, fighter, null, options);

  it("takes only this class's picks at the new level", () => {
    const added = levelUpGrants(plan, {
      grantPicks: [
        { ...slot, class: 'test/bard', kind: 'asi_or_feat', feat: tough.ref },
        { ...slot, class: 'test/bard', kind: 'weapon_mastery', item: 'test/dagger' },
        { ...slot, class: fighter.ref, kind: 'asi_or_feat' },
      ],
      asiBonuses: [
        { class: 'test/bard', level: 4, pickNo: 1, ability: 'DEX', bonus: 2 },
        { class: fighter.ref, level: 4, pickNo: 1, ability: 'CON', bonus: 2 },
      ],
    });

    expect(added).toEqual({
      asi: { kind: 'bonuses', bonuses: [{ ability: 'CON', bonus: 2 }] },
      grants: [],
    });
  });

  it('has no increase while no bonus is chosen', () => {
    const grantPicks = [{ ...slot, class: fighter.ref, kind: 'asi_or_feat' as const }];

    expect(levelUpGrants(plan, { grantPicks, asiBonuses: [] }).asi).toBeNull();
  });

  it('adds the spells the class does not already have prepared or granted', () => {
    const row = { class: 'test/wizard', inSpellbook: true, prepared: true };
    const stored = character({
      spells: [
        { ...row, spell: 'test/kept' },
        { ...row, spell: 'test/booked', prepared: false },
        { ...row, spell: 'test/given', prepared: false, granted: true },
      ],
      cantrips: [{ spell: 'test/light', class: 'test/wizard' }],
    });

    const added = levelUpSpells(stored, 'test/wizard', {
      spells: [
        { ...row, spell: 'test/kept' },
        { ...row, spell: 'test/booked' },
        { ...row, spell: 'test/given' },
        { ...row, spell: 'test/new' },
        { ...row, spell: 'test/other', class: 'test/bard' },
      ],
      cantrips: [
        { spell: 'test/light', class: 'test/wizard' },
        { spell: 'test/spark', class: 'test/wizard' },
      ],
    });

    expect(added).toEqual({
      preparedSpells: ['test/booked', 'test/new'],
      cantrips: ['test/spark'],
      replacedCantrips: [],
      replacedSpells: [],
    });
  });

  it('prepares a book spell without writing a second row', () => {
    const wizard = classChoice({
      ref: 'test/wizard',
      preparedCounts: [
        { level: 1, maxPrepared: 1 },
        { level: 2, maxPrepared: 2 },
      ],
      spellSlots: [{ level: 1, slotLevel: 1, count: 2 }],
      features: [
        {
          ref: 'test/spellbook',
          name: 'Spellbook',
          level: 1,
          choices: [{ key: 'book', kind: 'spellbook', counts: [{ level: 1, count: 1 }], options: [] }],
        },
      ] as unknown as ClassChoice['features'],
    });
    const caster = character({
      classes: [{ class: wizard.ref, level: 1, subclass: null }],
      spells: [{ spell: 'test/shield', class: wizard.ref, prepared: false, inSpellbook: true }],
      featureChoices: [
        {
          feature: 'test/spellbook',
          choiceKey: 'book',
          pickNo: 1,
          payload: { spell: 'test/shield' },
        },
      ],
    });
    const list = {
      ...options,
      spells: [{ ref: 'test/shield', name: 'Shield', level: 1 }],
    } as unknown as ClassOptions;

    const next = applyLevelUp(caster, planLevelUp(caster, wizard, null, list), {
      preparedSpells: ['test/shield'],
    });

    expect(next.spells).toEqual([
      { spell: 'test/shield', class: wizard.ref, prepared: true, inSpellbook: true },
    ]);
  });
});

describe('level-up undo snapshot write path', () => {
  let port: NodeSqlitePort;

  beforeEach(async () => {
    port = new NodeSqlitePort();
    await port.open();
    await runMigrations(port, MIGRATIONS);
    await port.exec(FIXTURE_SQL);
  });

  afterEach(async () => {
    await port.close();
  });

  function firstLevel(): Character {
    return {
      ...characterFixture,
      classes: [{ class: 'my-homebrew/fighter', level: 1, subclass: null }],
      grantPicks: characterFixture.grantPicks.filter(
        (pick) => pick.level === 1 && pick.kind !== 'asi_or_feat',
      ),
      asiBonuses: [],
      grantedSpells: [],
      spells: [],
      cantrips: [],
    };
  }

  it('writes the step and its snapshot in the level-up save', async () => {
    const first = firstLevel();
    await saveCharacter(port, first);

    const second: Character = {
      ...first,
      classes: [{ class: 'my-homebrew/fighter', level: 2, subclass: null }],
    };
    const snapshot = JSON.stringify(first);
    await saveCharacter(port, second, {
      mode: 'replace',
      levelStep: {
        classRef: 'my-homebrew/fighter',
        fromLevel: 1,
        toLevel: 2,
        snapshot,
      },
    });

    const step = await port.get<{
      class_ref: string;
      from_level: number;
      to_level: number;
      snapshot: string;
    }>('SELECT class_ref, from_level, to_level, snapshot FROM character_level_step');

    expect(step).toEqual({
      class_ref: 'my-homebrew/fighter',
      from_level: 1,
      to_level: 2,
      snapshot,
    });
  });

  it('infers the step when a replace raises one class by one level', async () => {
    const first = firstLevel();
    await saveCharacter(port, first);

    await saveCharacter(port, {
      ...first,
      classes: [{ class: 'my-homebrew/fighter', level: 2, subclass: null }],
    });

    const step = await port.get<{ snapshot: string }>(
      'SELECT snapshot FROM character_level_step',
    );
    expect(step?.snapshot).toBe(JSON.stringify(first));
  });

  it('undo writes the snapshot and clears the history', async () => {
    const first = firstLevel();
    await saveCharacter(port, first);
    const second: Character = {
      ...first,
      classes: [{ class: 'my-homebrew/fighter', level: 2, subclass: null }],
    };
    await saveCharacter(port, second);

    await saveCharacter(port, first, { mode: 'replace' });

    expect(
      await port.get<{ n: number }>('SELECT COUNT(*) AS n FROM character_level_step'),
    ).toEqual({ n: 0 });
    const stored = await port.get<{ level: number }>(
      'SELECT level FROM character_class WHERE character_id = (SELECT id FROM player_character WHERE uuid = ?)',
      [first.uuid],
    );
    expect(stored?.level).toBe(1);
  });
});

describe('level-up prepared pool', () => {
  const spell = (ref: string, level: number) => ({
    ref,
    name: ref,
    level,
    school: 'evocation' as const,
    ritual: false,
    concentration: false,
    castingTime: '1 action',
    range: '30 feet',
    duration: 'Instantaneous',
    components: 'V',
    description: null,
    dealsDamage: false,
    attackRoll: false,
  });
  const bard = classChoice({
    ref: 'test/bard',
    name: 'Bard',
    spellcastingAbility: 'CHA',
    castingProgression: 'full',
    preparedCounts: [
      { level: 1, maxPrepared: 4 },
      { level: 10, maxPrepared: 15 },
    ],
    spellSlots: [{ level: 1, slotLevel: 5, count: 2 }],
  });
  const bardList: ClassOptions = {
    ...options,
    spells: [spell('test/vicious-mockery', 0), spell('test/healing-word', 1)],
    preparedPool: [{ level: 10, classRef: 'test/cleric' }],
  };
  const clericList: ClassOptions = {
    ...options,
    spells: [spell('test/sacred-flame', 0), spell('test/spirit-guardians', 3)],
  };
  const lists = { 'test/cleric': clericList };
  const bardAt = (level: number) =>
    character({ classes: [{ class: bard.ref, level, subclass: null }] });
  const offered = (level: number) =>
    planLevelUp(bardAt(level), bard, null, bardList, [bard], undefined, lists).options.spells.map(
      (entry) => entry.ref,
    );

  it('offers the pooled levelled spells when the level reaches the pool', () => {
    expect(offered(9)).toContain('test/spirit-guardians');
  });

  it('keeps the Bard list alone below the pool level', () => {
    expect(offered(8)).not.toContain('test/spirit-guardians');
  });

  it('never offers a pooled cantrip', () => {
    expect(offered(9)).not.toContain('test/sacred-flame');
  });

  const knowing = (level: number) => ({
    ...bardAt(level),
    spells: [
      { spell: 'test/healing-word', class: bard.ref, prepared: true, inSpellbook: false },
    ],
  });
  const levelUpFrom = (level: number) =>
    planLevelUp(knowing(level), bard, null, bardList, [bard], undefined, lists);

  it('replaces one prepared Bard spell with a pooled one on reaching level 10', () => {
    const plan = levelUpFrom(9);
    const next = applyLevelUp(knowing(9), plan, {
      replacedSpells: ['test/healing-word'],
      preparedSpells: ['test/spirit-guardians'],
    });

    expect(next.spells.map((row) => [row.spell, row.class])).toEqual([
      ['test/spirit-guardians', bard.ref],
    ]);
  });

  it('refuses a pooled spell as the replacement below level 10', () => {
    expect(() =>
      applyLevelUp(knowing(8), levelUpFrom(8), {
        replacedSpells: ['test/healing-word'],
        preparedSpells: ['test/spirit-guardians'],
      }),
    ).toThrow();
  });

  it('refuses a replacement to a class that changes its spells after a Long Rest', () => {
    const cleric = { ...bard, preparedChange: 'long_rest_any' as const };
    const plan = planLevelUp(knowing(9), cleric, null, bardList, [cleric], undefined, lists);

    expect(plan.replaceable).toBe(false);
    expect(() =>
      applyLevelUp(knowing(9), plan, { replacedSpells: ['test/healing-word'] }),
    ).toThrow();
  });

  it('allows only one replacement, and only of the class\'s own prepared spells', () => {
    const plan = levelUpFrom(9);

    expect(() =>
      applyLevelUp(knowing(9), plan, { replacedSpells: ['test/healing-word', 'test/other'] }),
    ).toThrow();
    expect(() => applyLevelUp(knowing(9), plan, { replacedSpells: ['test/other'] })).toThrow();
  });

  it('reads the replacement from what the player deselected and chose', () => {
    const target = knowing(9);
    const picked = {
      cantrips: [],
      spells: [
        { spell: 'test/spirit-guardians', class: bard.ref, prepared: true, inSpellbook: false },
      ],
    };

    expect(levelUpSpells(target, bard.ref, picked)).toEqual({
      cantrips: [],
      preparedSpells: ['test/spirit-guardians'],
      replacedCantrips: [],
      replacedSpells: ['test/healing-word'],
    });
  });
});
