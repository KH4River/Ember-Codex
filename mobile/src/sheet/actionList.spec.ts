import { describe, expect, it } from 'vitest';

import { EN } from '../../../shared/i18n/en';
import { text, translate, type MessageRef } from '../../../shared/i18n/messages';
import type { ActionDetail, SheetData, SheetResource } from '../../../shared/models/Sheet';
import { action, sheetEffect, sheetWith, spell, step } from '../../../shared/testing/sheet-fixture';
import { actionText } from '../../../shared/characters/sheetViews';
import { actionList, rowButtons } from './actionList';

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

    expect(actionList(sheet, english)?.map((section) => section.label)).toEqual([
      'sheet.actionsSection',
      'sheet.bonusActionsSection',
      'sheet.reactionsSection',
      'sheet.otherActionsSection',
    ]);
  });

  it('keeps Action and drops the other empty sections', () => {
    const sheet = sheetWith({ actions: [swing('bonus', { activation: 'bonus_action' })] });

    expect(
      actionList(sheet, english)?.map((section) => [section.label, section.rows.length])
    ).toEqual([
      ['sheet.actionsSection', 0],
      ['sheet.bonusActionsSection', 1],
    ]);
  });

  it('has nothing to offer at 0 hit points', () => {
    expect(actionList(withHp(sheetWith({ actions: [swing('main')] }), 0), english)).toBeNull();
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
    });
  });

  it('prints a save and offers no button for it', () => {
    const save = step({ kind: 'save', ability: 'DEX', dc: 15 });

    expect(buttons(swing('breath', { steps: [save] }))).toMatchObject({
      hit: null,
      dc: { dc: 15, ability: 'DEX' },
      use: null,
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

  it('reads the feature that grants an action spending no pool', () => {
    const row = swing('arcane', { ownerKind: 'feature', owner: 'test/arcane' });
    const sheet = sheetWith({
      actions: [row],
      features: [{ ref: 'test/arcane', name: 'Arcane Recovery', description: 'Recover.' } as never],
    });

    expect(actionText(sheet, row, () => '')).toBe('Recover.');
  });
});
