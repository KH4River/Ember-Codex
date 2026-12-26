import { describe, expect, it } from 'vitest';

import { EN } from '../i18n/en';
import { text, translate, type MessageRef } from '../i18n/messages';
import type {
  ActionCost,
  ActionDetail,
  SheetData,
  SheetMetamagicContent,
  SheetResource,
} from '../models/Sheet';
import { action, sheetEffect, sheetWith, spell, step } from '../testing/sheet-fixture';
import { hitText } from './sheetRolls';
import { actionText } from './sheetViews';
import {
  actionList,
  actionPlay,
  actionSubtitle,
  damageChoiceLabel,
  reactionLabel,
  rowButtons,
  rowPress,
} from './sheetActions';
import { asksBeforeCast } from './sheetSpells';

const english = (message: MessageRef): string => translate(EN, message);

const swing = (ref: string, overrides: Partial<ActionDetail> = {}): ActionDetail =>
  action({ ref, key: ref, name: text(ref), steps: [step()], ...overrides });

const withHp = (sheet: SheetData, current: number): SheetData => ({
  ...sheet,
  character: { ...sheet.character, hp: { max: 10, current, temp: 0 } },
});

describe('actionList', () => {
  it('lists the sections in the order a turn spends them', () => {
    const sheet = sheetWith({
      actions: [
        swing('tracker', { activation: 'free' }),
        swing('react', { activation: 'reaction' }),
        swing('bonus', { activation: 'bonus_action' }),
        swing('main'),
      ],
    });

    expect(actionList(sheet, english).map((section) => section.label)).toEqual([
      'sheet.actionsSection',
      'sheet.bonusActionsSection',
      'sheet.reactionsSection',
      'sheet.otherActionsSection',
    ]);
  });

  it('keeps Action and drops the other empty sections', () => {
    const sheet = sheetWith({ actions: [swing('bonus', { activation: 'bonus_action' })] });

    expect(
      actionList(sheet, english).map((section) => [section.label, section.rows.length])
    ).toEqual([
      ['sheet.actionsSection', 0],
      ['sheet.bonusActionsSection', 1],
    ]);
  });

  it('lists the sections at 0 hit points', () => {
    const down = withHp(sheetWith({ actions: [swing('main')] }), 0);

    expect(actionList(down, english).map((section) => section.label)).toEqual([
      'sheet.actionsSection',
    ]);
  });
});

describe('rowButtons', () => {
  const buttons = (row: ActionDetail, overrides: Partial<SheetData> = {}) =>
    rowButtons(sheetWith({ actions: [row], ...overrides }), row);

  it('rolls to hit and each damage step', () => {
    const hit = step({ damage: [{ dice: '1d8', type: 'slashing' }] });

    expect(buttons(swing('axe', { steps: [hit] }))).toEqual({
      // Level 1 proficiency, no ability modifier.
      hit: 2,
      dc: null,
      damage: [hit],
      use: null,
      cast: null,
      noSlot: false,
      ready: true,
    });
  });

  it('offers Use on a saving throw or a check, with or without damage', () => {
    const save = step({ kind: 'save', ability: 'DEX', dc: 15 });
    const burn = step({ kind: 'damage', damage: [{ dice: '2d6', type: 'fire' }] });
    const grab = step({ kind: 'check', ability: 'STR', dc: 12 });

    expect(buttons(swing('breath', { steps: [save] }))).toMatchObject({
      hit: null,
      dc: { dc: 15, ability: 'DEX' },
      use: 'primary',
    });
    expect(buttons(swing('grab', { steps: [grab] })).use).toBe('primary');
    expect(buttons(swing('flame', { steps: [save, burn] }))).toMatchObject({
      dc: { dc: 15, ability: 'DEX' },
      damage: [burn],
      use: 'primary',
    });
  });

  it('gives a heal and an effect a Use button', () => {
    const heal = step({ kind: 'heal', dice: '1d10' });
    const rage = step({ kind: 'apply_effect' });

    expect(buttons(swing('heal', { steps: [heal] })).use).toBe('primary');
    expect(buttons(swing('rage', { steps: [rage] })).use).toBe('primary');
  });

  it('gives a check without a DC a Use button, so it can still be rolled', () => {
    const hide = step({ kind: 'check', ability: 'DEX', dc: null });

    expect(buttons(swing('hide', { steps: [hide] })).use).toBe('primary');
  });

  it('casts a spell that spends a slot, rather than using it', () => {
    const ward = swing('spell:test/ward:test/mage', {
      source: 'spell',
      ownerKind: 'spell',
      owner: 'test/ward',
      slotLevel: 1,
      slotPool: 'spellcasting',
      steps: [step({ kind: 'apply_effect' })],
    });

    const row = buttons(ward, { spells: [spell({ ref: 'test/ward' })] });

    expect([row.use, row.cast?.spell.ref]).toEqual(['cast', 'test/ward']);
  });

  it('offers a reaction its own button', () => {
    const parry = swing('parry', { steps: [], mitigation: { operation: 'half' } as never });

    expect(buttons(parry).use).toBe('reaction');
  });

  it('offers Use for an action an effect overrides', () => {
    const effect = sheetEffect({
      actionOverrides: [{ action: 'dash', activation: 'bonus_action' }],
    });

    expect(buttons(swing('dash', { steps: [] }), { effects: [effect] }).use).toBe('override');
  });
});

describe('actionText', () => {
  it('reads the note the action carries', () => {
    const row = swing('shove', { note: text('Push it.') });

    expect(actionText(sheetWith({ actions: [row] }), row, () => 'Push it.')).toBe('Push it.');
  });

  it('falls back to the text of the feature behind the pool it spends', () => {
    const resource = { ref: 'test/rage', name: 'Rage', featureRef: 'test/f' } as SheetResource;
    const row = swing('rage', {
      costs: [{ kind: 'resource', resource: 'test/rage', amount: 1 } as never],
    });
    const sheet = sheetWith({
      actions: [row],
      resources: [resource],
      features: [{ ref: 'test/f', name: 'Rage', description: 'Angry.' } as never],
    });

    expect(actionText(sheet, row, () => '')).toBe('Angry.');
  });

  const poolRow = (features: SheetData['features']) => {
    const resource = {
      ref: 'test/wind',
      name: 'Second Wind',
      featureRef: 'test/f',
    } as SheetResource;
    const row = swing('resource:test/wind', {
      costs: [{ kind: 'resource', resource: 'test/wind', amount: 1 } as never],
      steps: [step({ kind: 'note', label: text('Use') })],
    });
    return { row, sheet: sheetWith({ actions: [row], resources: [resource], features }) };
  };

  it('reads a pool row from the feature behind it, not its note', () => {
    const feature = { ref: 'test/f', name: 'Second Wind', description: 'Catch your breath.' };
    const { sheet, row } = poolRow([feature as never]);

    expect(actionText(sheet, row, () => 'Use')).toBe('Catch your breath.');
  });

  it('has no text for a pool row whose feature is not installed', () => {
    const { sheet, row } = poolRow([]);

    expect(actionText(sheet, row, () => 'Use')).toBeNull();
  });

  it('reads the feature that grants an action spending no pool', () => {
    const row = swing('arcane', { ownerKind: 'feature', owner: 'test/arcane' });
    const sheet = sheetWith({
      actions: [row],
      features: [{ ref: 'test/arcane', name: 'Arcane Recovery', description: 'Recover.' } as never],
    });

    expect(actionText(sheet, row, () => '')).toBe('Recover.');
  });
});

/** A level 1 spell attack that starts an effect, with a slot at levels 1 and 2. */
const orbSheet = (spent1: number, spent2 = 0) => {
  const row = swing('spell:test/orb:test/mage', {
    source: 'spell',
    ownerKind: 'spell',
    owner: 'test/orb',
    slotLevel: 1,
    slotPool: 'spellcasting',
    costs: [{ kind: 'spell_slot', pool: 'spellcasting', level: 1, amount: 1 } as ActionCost],
    steps: [step(), step({ kind: 'apply_effect' })],
  });
  const slot = (slotLevel: number, spent: number) => ({
    pool: 'spellcasting' as const,
    slotLevel,
    spent,
    shortRestGeneration: 0,
    longRestGeneration: 0,
  });
  const sheet = sheetWith({
    spells: [spell({ ref: 'test/orb', level: 1 })],
    actions: [row],
    spellSlotMax: [
      { pool: 'spellcasting', level: 1, max: 1 },
      { pool: 'spellcasting', level: 2, max: 1 },
    ],
    spellSlots: [slot(1, spent1), slot(2, spent2)],
  });
  return { sheet, row };
};

describe('actionPlay', () => {
  it('casts a spell row from the lowest level with a slot left', () => {
    const { sheet, row } = orbSheet(1);

    const play = actionPlay(sheet, row, null);

    expect(play?.action.costs.map((cost) => cost.level)).toEqual([2]);
    expect(play?.effects).toHaveLength(1);
  });

  it('casts at the spell level once every slot is spent', () => {
    const { sheet, row } = orbSheet(1, 1);

    expect(actionPlay(sheet, row, null)?.action.costs.map((cost) => cost.level)).toEqual([1]);
  });

  it('rolls the first step of an action with no spell behind it', () => {
    const row = swing('lone', { source: 'spell', steps: [step({ kind: 'heal', dice: '1d4' })] });

    expect(actionPlay(sheetWith({ actions: [row] }), row, null)?.step.kind).toBe('heal');
  });
});

describe('row texts', () => {
  it('prints a save with its ability', () => {
    const row = swing('breath', { steps: [step({ kind: 'save', ability: 'DEX', dc: 15 })] });

    expect(hitText(sheetWith({ actions: [row] }), row, english)).toBe(
      english({ key: 'sheet.dcWithAbility', values: { dc: 15, ability: 'DEX' } })
    );
  });

  it('prints an attack bonus signed, and nothing for a row that forces nothing', () => {
    const heal = swing('heal', { steps: [step({ kind: 'heal', dice: '1d4' })] });

    expect(hitText(sheetWith(), swing('axe'), english)).toBe('+2');
    expect(hitText(sheetWith(), heal, english)).toBeNull();
  });

  it('names the parts a view asks for, in its order', () => {
    const row = swing('claw', { attacks: 2, rangeText: '5 ft' });
    const sheet = sheetWith({ actions: [row] });

    expect(actionSubtitle(sheet, row, english, ['range', 'attacks', 'level'])).toBe(
      `5 ft · ${english({ key: 'sheet.attacksPerAction', values: { count: 2 } })}`
    );
  });

  it('names what a reaction does', () => {
    const parry = swing('parry', { mitigation: { operation: 'half' } as never });
    const block = swing('block', { mitigation: { operation: 'reduce' } as never });
    const luck = swing('luck', { reroll: {} as never });

    expect([parry, block, luck].map(reactionLabel)).toEqual([
      'sheet.reaction.half',
      'sheet.reaction.reduce',
      'sheet.reaction.reroll',
    ]);
  });

  it('names a damage roll, leaving out the word Attack on the attack itself', () => {
    const hit = step({ damage: [{ dice: '1d8', type: 'slashing' }] });
    const two = step({
      kind: 'damage',
      label: text('Two hands'),
      damage: [{ dice: '1d10', type: 'slashing' }],
    });

    expect(damageChoiceLabel(sheetWith(), swing('axe'), hit, 0, () => 'Attack')).toBe('1d8');
    expect(damageChoiceLabel(sheetWith(), swing('axe'), two, 1, () => 'Two hands')).toBe('Two hands · 1d10');
  });
});

describe('rowPress', () => {
  it('asks about a spell with a choice to make, at its own level', () => {
    const { sheet, row } = orbSheet(0);

    expect(rowPress(sheet, row, null)).toMatchObject({ ask: { level: 1, damageType: null } });
  });

  it('asks a plain cantrip about Metamagic in a view that offers it there', () => {
    const { sheet, row } = orbSheet(0);
    const cantrip = { ...sheet.spells[0], level: 0 };
    const known = {
      ...row,
      costs: [],
      slotPool: null,
      slotLevel: undefined,
      metamagics: [{ ref: 'test/quick' } as SheetMetamagicContent],
    };
    const plain = { ...sheet, spells: [cantrip], actions: [known] };

    expect(rowPress(plain, known, null)).toHaveProperty('play');
    expect(rowPress(plain, known, null, asksBeforeCast)).toMatchObject({ ask: { level: 0 } });
  });

  it('throws a row with nothing to ask', () => {
    const row = swing('axe');

    expect(rowPress(sheetWith({ actions: [row] }), row, null)).toMatchObject({
      play: { step: { kind: 'attack' } },
    });
    expect(rowPress(sheetWith(), swing('mute', { steps: [] }), null)).toBeNull();
  });
});

describe('a row with a check beside its damage', () => {
  it("still offers the check, which is the character's own roll", () => {
    const grab = step({ kind: 'check', ability: 'STR', dc: 12 });
    const crush = step({ kind: 'damage', damage: [{ dice: '1d6', type: 'bludgeoning' }] });
    const row = swing('grab', { steps: [grab, crush] });

    expect(rowButtons(sheetWith({ actions: [row] }), row).use).toBe('primary');
  });
});

describe('a note on a row that spends a pool', () => {
  it('stays the text of a row that is not the pool itself', () => {
    const resource = { ref: 'test/dice', name: 'Dice', featureRef: null } as SheetResource;
    const row = swing('trip', {
      costs: [{ kind: 'resource', resource: 'test/dice', amount: 1 } as never],
      steps: [step({ kind: 'note', label: text('Trip it.') })],
    });
    const sheet = sheetWith({ actions: [row], resources: [resource] });

    expect(actionText(sheet, row, () => 'Trip it.')).toBe('Trip it.');
  });
});
