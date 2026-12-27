import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { SheetItemContent } from '../models/Sheet';
import {
  action,
  concentrating,
  feature,
  sheetEffect,
  sheetWith,
  spell,
  step,
} from '../testing/sheet-fixture';
import { deriveSheet } from './derive';
import {
  abilityGroups,
  actionGroups,
  actionSections,
  carriedWeight,
  chosenOptions,
  classLine,
  concentrationRounds,
  deathState,
  featureGroups,
  hpStatus,
  inventoryRows,
  maxHitDice,
  passiveRows,
  slotRows,
  spellGroupsByLevel,
  totalLevel,
  untrainedArmour,
  canCast,
} from './sheetViews';

const t = (message: MessageRef): string => translate(EN, message);

const item = (overrides: Partial<SheetItemContent>): SheetItemContent => ({
  ref: 'test/item',
  name: 'Item',
  weight: 1,
  costCp: 0,
  requiresAttunement: false,
  isMagicalItem: false,
  hasEffects: false,
  description: null,
  armour: null,
  weapon: null,
  ...overrides,
});

const withCharacter = (hp: { max: number; current: number; temp: number }) => {
  const base = sheetWith();
  return sheetWith({ character: { ...base.character, hp } });
};

describe('level and hit points', () => {
  it('adds the class levels and prints a multiclass line', () => {
    const base = sheetWith();
    const sheet = sheetWith({
      character: {
        ...base.character,
        classes: [
          { class: 'test/fighter', level: 3, subclass: null },
          { class: 'test/wizard', level: 2, subclass: null },
        ],
      },
      classes: [
        { ref: 'test/fighter', name: 'Fighter', level: 3, hitDie: 10, spellcastingAbility: null, castingProgression: 'none' },
        { ref: 'test/wizard', name: 'Wizard', level: 2, hitDie: 6, spellcastingAbility: 'INT', castingProgression: 'full' },
      ],
    });
    expect(totalLevel(sheet)).toBe(5);
    expect(maxHitDice(sheet)).toBe(5);
    expect(classLine(sheet)).toBe('Fighter 3 / Wizard 2');
    expect(classLine(sheetWith())).toBeNull();
  });

  it('is bloodied at half, the half included, and never at 0', () => {
    expect(hpStatus(withCharacter({ max: 10, current: 6, temp: 0 }))).toBeNull();
    expect(hpStatus(withCharacter({ max: 10, current: 5, temp: 0 }))).toBe('bloodied');
    expect(hpStatus(withCharacter({ max: 10, current: 0, temp: 0 }))).toBeNull();
  });

  it('names the death-save state from the counts', () => {
    const at = (successes: number, failures: number) =>
      sheetWith({
        combat: { ...sheetWith().combat, deathSaveSuccesses: successes, deathSaveFailures: failures },
      });
    expect(deathState(at(0, 0), t)).toBe(EN['sheet.death.rolling']);
    expect(deathState(at(3, 1), t)).toBe(EN['sheet.death.stable']);
    expect(deathState(at(1, 3), t)).toBe(EN['sheet.death.dead']);
  });
});

describe('inventory', () => {
  const base = sheetWith();
  const carried = (ref: string, quantity: number, equipped = false) => ({
    item: ref,
    quantity,
    equipped,
    attuned: false,
  });

  it('puts magic first, weighs the carried quantity and rounds to a tenth', () => {
    const sheet = sheetWith({
      character: {
        ...base.character,
        items: [carried('test/rope', 2), carried('test/wand', 1)],
      },
      items: [
        item({ ref: 'test/rope', name: 'Rope', weight: 5.05 }),
        item({ ref: 'test/wand', name: 'Wand', weight: 1, isMagicalItem: true }),
      ],
    });
    const rows = inventoryRows(sheet);
    expect(rows.map((row) => row.name)).toEqual(['Wand', 'Rope']);
    expect(carriedWeight(rows)).toBe(11.1);
  });

  it('names an item the pack no longer has from its ref', () => {
    const sheet = sheetWith({
      character: { ...base.character, items: [carried('pack/lost-item', 1)] },
    });
    expect(inventoryRows(sheet)[0].name).toBe('lost item');
  });

  it('lists worn armour outside the character training', () => {
    const plate = item({
      ref: 'test/plate',
      name: 'Plate',
      armour: { type: 'heavy', baseAc: 18, maxDexBonus: 0, stealthDisadvantage: true },
    });
    const sheet = sheetWith({
      character: { ...base.character, items: [carried('test/plate', 1, true)] },
      items: [plate],
      training: { armourTypes: ['light'], weaponCategories: [], weaponLimits: [], tools: [], languages: [] },
    });
    expect(untrainedArmour(sheet, inventoryRows(sheet)).map((row) => row.name)).toEqual(['Plate']);
    const trained = { ...sheet, training: { ...sheet.training, armourTypes: ['heavy' as const] } };
    expect(untrainedArmour(trained, inventoryRows(trained))).toEqual([]);
  });
});

describe('features', () => {
  const base = sheetWith();

  it('groups by owner in class-to-origin order and sorts rows by level', () => {
    const sheet = sheetWith({
      features: [
        feature({ ref: 'test/b', name: 'B', ownerKind: 'background', owner: 'test/sage', ownerName: 'Sage' }),
        feature({ ref: 'test/l3', name: 'Later', level: 3 }),
        feature({ ref: 'test/l1', name: 'First', level: 1 }),
      ],
    });
    const groups = featureGroups(sheet, t);
    expect(groups.map((group) => group.label)).toEqual(['Fighter', 'Sage']);
    expect(groups[0].rows.map((row) => row.name)).toEqual(['First', 'Later']);
  });

  it('titles the feats with their kind, since no owner gave them', () => {
    const alert = feature({ ref: 'test/alert', ownerKind: 'feat', owner: 'feat', ownerName: '' });
    const [group] = featureGroups(sheetWith({ features: [alert] }), t);

    expect(group.label).toBe('Feats');
    expect(group.kindLabel).toBeUndefined();
  });

  it('nests a chosen option under the feature that offered it', () => {
    const parent = feature({ ref: 'test/style', name: 'Fighting Style' });
    const child = feature({ ref: 'test/archery', name: 'Archery' });
    const sheet = sheetWith({
      character: {
        ...base.character,
        featureChoices: [
          {
            feature: 'test/style',
            payload: { feature: 'test/archery' },
          } as (typeof base.character.featureChoices)[number],
        ],
      },
      features: [parent, child],
    });
    expect(featureGroups(sheet, t)[0].rows.map((row) => row.name)).toEqual(['Fighting Style']);
    expect(chosenOptions(sheet, parent)?.map((row) => row.name)).toEqual(['Archery']);
    expect(chosenOptions(sheet, child)).toBeNull();
  });
});

describe('actions', () => {
  const attack = action({
    ref: 'test/slash',
    key: 'slash',
    group: 'attack',
    source: 'weapon',
    steps: [step({ kind: 'attack' })],
  });
  const dodge = action({
    ref: 'test/dodge',
    key: 'dodge',
    group: 'standard',
    source: 'core',
    steps: [step({ kind: 'note' })],
  });
  const dash = action({
    ref: 'test/dash',
    key: 'dash',
    group: 'standard',
    source: 'core',
    steps: [step({ kind: 'note' })],
  });

  it('keeps a rolling row and turns a log-only one into a mention', () => {
    const groups = actionGroups(sheetWith({ actions: [attack, dodge] }), t);
    expect(groups.map((group) => group.group)).toEqual(['standard', 'attack']);
    expect(groups[0].rows).toEqual([]);
    expect(groups[0].mentions).toEqual([dodge]);
    expect(groups[1].rows).toEqual([attack]);
  });

  it('gives an overridden standard action a row under the new activation', () => {
    const sheet = sheetWith({
      actions: [dash],
      effects: [
        sheetEffect({
          ref: 'test/cunning',
          name: 'Cunning Action',
          actionOverrides: [{ action: 'dash', activation: 'bonus_action' }],
        }),
      ],
    });
    const sections = actionSections(sheet, actionGroups(sheet, t), 'all');
    expect(sections.map((section) => section.label)).toEqual(['sheet.bonusActionsSection']);
    expect(sections[0].rows).toEqual([dash]);
  });

  it('files a row that spends a pool under its activation, and a manual one under Other', () => {
    const spending = (ref: string, activation: 'bonus_action' | 'manual') =>
      action({
        ref,
        key: ref,
        group: 'feature',
        activation,
        costs: [{ kind: 'resource', resource: 'test/pool', amount: 1 } as never],
      });
    const bonus = spending('test/surge', 'bonus_action');
    const manual = spending('test/points', 'manual');
    const sheet = sheetWith({
      actions: [bonus, manual],
      resources: [{ ref: 'test/pool' } as never],
    });

    const sections = actionSections(sheet, actionGroups(sheet, t), 'all');

    expect(sections.map((section) => [section.label, section.rows])).toEqual([
      ['sheet.bonusActionsSection', [bonus]],
      ['sheet.otherActionsSection', [manual]],
    ]);
  });

  it('narrows the sections with the chip', () => {
    const sheet = sheetWith({ actions: [attack, dodge] });
    const groups = actionGroups(sheet, t);
    expect(actionSections(sheet, groups, 'attack')[0].rows).toEqual([attack]);
    expect(actionSections(sheet, groups, 'limited')).toEqual([]);
    expect(actionSections(sheet, groups, 'action')[0].mentions).toEqual([dodge]);
  });
});

describe('spells and slots', () => {
  const cast = (level: number, name: string) =>
    action({
      ref: `spell:test/${name}:test/mage`,
      key: name,
      name: [{ kind: 'text', text: name }],
      source: 'spell',
      ownerKind: 'spell',
      owner: `test/${name}`,
      slotLevel: level,
      slotPool: 'spellcasting',
    });

  it('prints one row per slot level the character has at or above the spell', () => {
    const sheet = sheetWith({
      spells: [spell({ ref: 'test/bolt', name: 'Bolt', level: 1 }), spell({ ref: 'test/light', name: 'Light', level: 0 })],
      actions: [cast(1, 'bolt'), cast(0, 'light')],
      spellSlotMax: [
        { pool: 'spellcasting', level: 1, max: 2 },
        { pool: 'spellcasting', level: 2, max: 1 },
      ],
    });
    const groups = spellGroupsByLevel(sheet, null, t);
    expect(groups.map((group) => group.level)).toEqual([0, 1, 2]);
    expect(groups.map((group) => group.label)).toEqual(['Cantrip', 'Level 1', 'Level 2']);
    expect(spellGroupsByLevel(sheet, 2, t).map((group) => group.level)).toEqual([2]);
  });

  it('reads a pact slot level as the only level', () => {
    const sheet = sheetWith({
      spells: [spell({ ref: 'test/hex', name: 'Hex', level: 1 })],
      actions: [{ ...cast(1, 'hex'), slotPool: 'pact' }],
      spellSlotMax: [{ pool: 'pact', level: 3, max: 2 }],
    });
    expect(spellGroupsByLevel(sheet, null, t).map((group) => group.level)).toEqual([3]);
  });

  it('pairs each slot with what it has spent', () => {
    const sheet = sheetWith({
      spellSlotMax: [
        { pool: 'spellcasting', level: 1, max: 4 },
        { pool: 'spellcasting', level: 2, max: 2 },
      ],
      spellSlots: [
        { pool: 'spellcasting', slotLevel: 2, spent: 1, shortRestGeneration: 0, longRestGeneration: 0 },
      ],
    });
    expect(slotRows(sheet)).toEqual([
      { pool: 'spellcasting', level: 1, max: 4, spent: 0 },
      { pool: 'spellcasting', level: 2, max: 2, spent: 1 },
    ]);
  });
});

describe('concentration', () => {
  it('has no rounds without a concentration', () => {
    expect(concentrationRounds(sheetWith())).toBeNull();
  });

  it('counts the effect duration against the remaining rounds', () => {
    const sheet = sheetWith({
      concentration: { ...concentrating('Bless'), durationKind: 'rounds', remaining: 7 },
      activeEffects: [
        {
          id: 1,
          spell: null,
          feature: null,
          item: null,
          effect: null,
          name: 'Bless',
          durationKind: 'minutes',
          durationAmount: 1,
          remaining: 7,
          expiresOn: 'turn_end',
          concentration: true,
          note: null,
          startedRound: 0,
        },
      ],
    });
    expect(concentrationRounds(sheet)).toEqual({ total: 10, remaining: 7 });
  });

  it('draws no marks for an open-ended concentration', () => {
    const sheet = sheetWith({ concentration: { ...concentrating('Fly'), remaining: null } });
    expect(concentrationRounds(sheet)).toBeNull();
  });
});

describe('abilities and passives', () => {
  it('orders the ability cards in pairs and carries the save', () => {
    const sheet = sheetWith();
    const groups = abilityGroups(sheet, deriveSheet(sheet), t);
    expect(groups.map((group) => group.ability)).toEqual(['STR', 'CON', 'DEX', 'CHA', 'INT', 'WIS']);
    expect(groups[0].name).toBe('Strength');
    expect(groups[0].modifier).toBe(0);
  });

  it('leads the passives with perception, investigation and insight', () => {
    const skill = (ref: string, name: string) => ({ ref, name, ability: 'WIS' as const });
    const sheet = sheetWith({
      skills: [
        skill('test/arcana', 'Arcana'),
        skill('test/insight', 'Insight'),
        skill('test/athletics', 'Athletics'),
        skill('test/investigation', 'Investigation'),
        skill('test/perception', 'Perception'),
      ],
    });
    const rows = passiveRows(deriveSheet(sheet), t);
    expect(rows.map((row) => [row.name, row.spotlight])).toEqual([
      ['Perception', true],
      ['Investigation', true],
      ['Insight', true],
      ['Arcana', false],
      ['Athletics', false],
    ]);
    expect(rows[0].value).toBe(10);
  });

  it('words each skill and its proficiency rank', () => {
    const base = sheetWith();
    const sheet = sheetWith({
      skills: [{ ref: 'test/stealth', name: 'Stealth', ability: 'DEX' }],
      character: { ...base.character, skills: [{ skill: 'test/stealth', proficient: true, expertise: true }] },
    });
    const groups = abilityGroups(sheet, deriveSheet(sheet), t);
    const skill = groups.flatMap((group) => group.skills)[0];
    expect(skill.label).toBe('Stealth');
    expect(skill.proficiencyHint).toBe(t({ key: 'sheet.expertiseHint' }));
  });
});

describe('canCast', () => {
  it('is true with a spell and false with no spell and no spellcasting class', () => {
    const none = sheetWith();
    const one = sheetWith({ spells: [spell({ ref: 'test/bolt', name: 'Bolt', level: 1 })] });

    expect(canCast(none, deriveSheet(none))).toBe(false);
    expect(canCast(one, deriveSheet(one))).toBe(true);
  });
});
