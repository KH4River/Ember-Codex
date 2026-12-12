import { describe, expect, it } from 'vitest';

import { EN } from '../../../shared/i18n/en';
import { translate, type MessageRef } from '../../../shared/i18n/messages';
import type { ActiveEffect, SheetData } from '../../../shared/models/Sheet';
import { concentrating, sheetWith } from '../../../shared/testing/sheet-fixture';
import { statusChips } from './status';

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
