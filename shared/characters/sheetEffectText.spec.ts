import { describe, expect, it } from 'vitest';

import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { ActiveEffect, SheetEffect } from '../models/Sheet';
import { sheetEffect, sheetWith } from '../testing/sheet-fixture';
import { activeEffectSummary, effectSummary } from './sheetEffectText';

const english = (message: MessageRef): string => translate(EN, message);

const open = (effect: string | null): ActiveEffect => ({
  id: 1,
  spell: null,
  feature: null,
  item: null,
  effect,
  name: 'Rage',
  durationKind: 'rounds',
  durationAmount: 10,
  remaining: 10,
  expiresOn: 'turn_end',
  concentration: false,
  note: null,
  startedRound: 0,
});

describe('effectSummary', () => {
  it('summarises the extra action an effect grants', () => {
    const surge = sheetEffect({ name: 'Action Surge', extraActions: 1 });

    expect(effectSummary(sheetWith(), surge, english)).toBe('One extra action');
    expect(effectSummary(sheetWith(), { ...surge, extraActions: 2 }, english)).toBe(
      '2 extra actions'
    );
  });

  it('names the hit points an effect adds to the maximum', () => {
    const toughness = sheetEffect({ name: 'Toughness', hpMaxBonus: 5 });

    expect(effectSummary(sheetWith(), toughness, english)).toBe('+5 hit point maximum');
  });

  it('names a walking speed, another speed and a roll', () => {
    const effect = sheetEffect({
      speeds: [
        { kind: 'walk', delta: 10 },
        { kind: 'fly', delta: 0 },
      ],
      rollModifiers: [
        { scope: 'attack_roll', kind: 'flat', amount: -2 } as SheetEffect['rollModifiers'][number],
      ],
    });

    expect(effectSummary(sheetWith(), effect, english)).toBe(
      '+10 ft speed · Flying speed equal to your Speed · attack roll -2'
    );
  });

  it('says so when an effect changes no number', () => {
    expect(effectSummary(sheetWith(), sheetEffect(), english)).toBe(
      english({ key: 'sheet.noNumericEffect' })
    );
  });
});

describe('activeEffectSummary', () => {
  it('reads the content an open effect names', () => {
    const sheet = sheetWith({ effects: [sheetEffect({ extraActions: 1 })] });

    expect(activeEffectSummary(sheet, open('test/effect'), english)).toBe('One extra action');
  });

  it('has no summary for an effect whose content is not installed', () => {
    expect(activeEffectSummary(sheetWith(), open('gone/effect'), english)).toBe('');
  });
});
