import { describe, expect, it } from 'vitest';

import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { ActiveEffect, SheetData } from '../models/Sheet';
import { concentrating, sheetWith } from '../testing/sheet-fixture';
import { concentrationTrack, offeredConditions, statusChips } from './sheetStatus';

const english = (message: MessageRef): string => translate(EN, message);

const effect = (overrides: Partial<ActiveEffect> = {}): ActiveEffect => ({
  id: 1,
  spell: null,
  feature: null,
  item: null,
  effect: null,
  name: 'Rage',
  durationKind: 'rounds',
  durationAmount: 10,
  remaining: 10,
  expiresOn: 'turn_end',
  concentration: false,
  note: null,
  startedRound: 0,
  ...overrides,
});

const busy = (turn: number): SheetData => {
  const base = sheetWith();
  return sheetWith({
    concentration: concentrating('Bless'),
    conditions: [{ condition: 'srd/prone', remainingRounds: null, severity: 1 }],
    activeEffects: [effect()],
    combat: { ...base.combat, turn },
  });
};

describe('statusChips', () => {
  it('has nothing to show when nothing is active', () => {
    expect(statusChips(sheetWith(), english)).toEqual([]);
  });

  it('lists concentration, conditions, effects and the turn, in that order', () => {
    expect(statusChips(busy(3), english)).toEqual([
      { kind: 'concentration', label: 'Concentrating: Bless' },
      { kind: 'condition', label: 'Prone' },
      { kind: 'effect', label: 'Rage' },
      { kind: 'turn', label: 'Turn 3' },
    ]);
  });

  it('counts no turn until one has been ended', () => {
    expect(statusChips(busy(0), english).map((chip) => chip.kind)).not.toContain('turn');
  });

  it('does not repeat the concentration spell as an effect', () => {
    const sheet = sheetWith({
      concentration: concentrating('Bless'),
      activeEffects: [effect({ name: 'Bless', concentration: true })],
    });

    expect(statusChips(sheet, english)).toEqual([
      { kind: 'concentration', label: 'Concentrating: Bless' },
    ]);
  });
});

describe('offeredConditions', () => {
  it('offers only the conditions not already on the sheet', () => {
    const content = ['srd/prone', 'srd/blinded'].map(
      (ref) => ({ ref } as SheetData['conditionContent'][number])
    );
    const sheet = sheetWith({
      conditionContent: content,
      conditions: [{ condition: 'srd/prone', remainingRounds: null, severity: 1 }],
    });

    expect(offeredConditions(sheet)).toEqual(['srd/blinded']);
  });
});

describe('concentrationTrack', () => {
  const held = (remaining: number, overrides: Partial<ActiveEffect>): SheetData =>
    sheetWith({
      concentration: { ...concentrating('Bless'), remaining },
      activeEffects: [effect({ name: 'Bless', concentration: true, ...overrides })],
    });

  it('counts the rounds down on marks', () => {
    const track = concentrationTrack(held(7, {}), english);

    expect(track?.left).toBe('7 left');
    expect(track?.marks.map((mark) => mark.spent)).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      true,
      true,
      true,
    ]);
  });

  it('draws no marks for a concentration too long to count', () => {
    const hour = held(600, { durationKind: 'hours', durationAmount: 1 });

    expect(concentrationTrack(hour, english)?.marks).toEqual([]);
  });

  it('words the rounds left when no total can be counted', () => {
    const spent = held(0, { durationKind: 'until_rest', durationAmount: null });

    expect(concentrationTrack(spent, english)).toEqual({ left: '0 rounds left', marks: [] });
  });

  it('has no track without a concentration', () => {
    expect(concentrationTrack(sheetWith(), english)).toBeNull();
  });
});
