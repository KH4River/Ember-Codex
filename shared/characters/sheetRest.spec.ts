import { readFileSync } from 'node:fs';

import { EN } from '../i18n/en';
import { ES } from '../i18n/es';
import { translate } from '../i18n/messages';
import type { ActiveEffect, SheetData, SheetResource } from '../models/Sheet';
import { action, concentrating, deepFreeze, sheetWith, step } from '../testing/sheet-fixture';
import { seededRandom } from './combat';
import {
  healFromHitDice,
  longRest,
  restActions,
  restActionUsed,
  rollHitDice,
  runRestAction,
  shortRest,
  spentAfter,
  finishTurn,
} from './sheetRest';
import { createSheetStore } from './sheetStore';

const NOW = Date.parse('2026-12-12T12:00:00Z');
const now = () => NOW;
const english = (message: Parameters<typeof translate>[1]) => translate(EN, message);

const pool = (overrides: Partial<SheetResource> = {}): SheetResource => ({
  ref: 'test/pool',
  name: 'Pool',
  classRef: null,
  featureRef: null,
  terms: [{ kind: 'constant', amount: 4 }],
  maxByLevel: [],
  minimum: 0,
  recovery: [
    { event: 'short_rest', amount: 1 },
    { event: 'long_rest' },
  ],
  manual: false,
  level: 1,
  spent: 3,
  maxOverride: null,
  shortRestGeneration: 0,
  longRestGeneration: 0,
  ...overrides,
});

const effect = (overrides: Partial<ActiveEffect>): ActiveEffect => ({
  id: 1,
  spell: null,
  feature: null,
  item: null,
  effect: null,
  name: 'Effect',
  durationKind: 'rounds',
  durationAmount: null,
  remaining: 3,
  expiresOn: 'turn_end',
  concentration: false,
  note: null,
  startedRound: 0,
  ...overrides,
});

const slot = (pool: 'spellcasting' | 'pact', slotLevel: number, spent: number) => ({
  pool,
  slotLevel,
  spent,
  shortRestGeneration: 0,
  longRestGeneration: 0,
});

const rested = (): SheetData => {
  const base = sheetWith();
  return deepFreeze(
    sheetWith({
      character: { ...base.character, hp: { max: 20, current: 4, temp: 3 } },
      resources: [pool()],
      uses: [{ effect: 'test/e', usesSpent: 2, shortRestGeneration: 0, longRestGeneration: 0 }],
      spellSlots: [slot('spellcasting', 1, 2), slot('pact', 1, 1)],
      concentration: concentrating('Bless'),
      activeEffects: [
        effect({ id: 1, name: 'Bless', concentration: true, durationKind: 'minutes' }),
        effect({ id: 2, name: 'Rested', durationKind: 'until_rest' }),
        effect({ id: 3, name: 'Round', durationKind: 'rounds' }),
        effect({ id: 4, name: 'Manual', durationKind: 'manual' }),
      ],
      combat: { ...base.combat, deathSaveSuccesses: 2, deathSaveFailures: 1 },
    }),
  );
};

describe('spentAfter', () => {
  const spent = { turn: new Set([1]), rest: new Set([2]) };

  it('ends the turn riders and keeps the rest riders at the end of a turn', () => {
    const next = spentAfter('endTurn', spent);
    expect([...next.turn]).toEqual([]);
    expect([...next.rest]).toEqual([2]);
  });

  it('clears both at either rest', () => {
    for (const event of ['shortRest', 'longRest'] as const) {
      const next = spentAfter(event, spent);
      expect([...next.turn, ...next.rest]).toEqual([]);
    }
  });
});

describe('shortRest', () => {
  it('counts the rest and recovers what each pool says', () => {
    const next = shortRest(rested());
    expect(next.character.rests.short).toBe(1);
    expect(next.resources[0].spent).toBe(2);
    expect(next.resources[0].shortRestGeneration).toBe(1);
    expect(next.uses[0].usesSpent).toBe(2);
    expect(next.uses[0].shortRestGeneration).toBe(1);
  });

  it('restores pact slots only', () => {
    const next = shortRest(rested());
    expect(next.spellSlots[0].spent).toBe(2);
    expect(next.spellSlots[1].spent).toBe(0);
    expect(next.spellSlots[1].shortRestGeneration).toBe(1);
  });
});

describe('a use that returns after a number of long rests', () => {
  const lethargy = (overrides: Partial<SheetResource> = {}) =>
    sheetWith({
      resources: [
        pool({
          terms: [{ kind: 'constant', amount: 1 }],
          spent: 1,
          recovery: [{ event: 'long_rest', restDice: '1d4' }],
          ...overrides,
        }),
      ],
    });

  it('rolls the rests it waits for at the first long rest after the use', () => {
    const next = longRest(lethargy(), english, now, () => 0.5);

    expect(next.resources[0].spent).toBe(1);
    expect(next.resources[0].restsLeft).toBe(2);
  });

  it('counts the first rest, so a roll of one returns the use at once', () => {
    const next = longRest(lethargy(), english, now, () => 0);

    expect(next.resources[0].spent).toBe(0);
    expect(next.resources[0].restsLeft).toBeNull();
  });

  it('returns the use when the wait runs out', () => {
    const waiting = lethargy({ restsLeft: 1 });

    const next = longRest(waiting, english, now, () => 0.99);

    expect(next.resources[0].spent).toBe(0);
    expect(next.resources[0].restsLeft).toBeNull();
  });

  it('keeps counting down while the use stays spent', () => {
    const next = longRest(lethargy({ restsLeft: 3 }), english, now, () => 0.99);

    expect(next.resources[0].spent).toBe(1);
    expect(next.resources[0].restsLeft).toBe(2);
  });

  it('does not roll for a use that was never spent', () => {
    const next = longRest(lethargy({ spent: 0 }), english, now, () => 0.5);

    expect(next.resources[0].restsLeft ?? null).toBeNull();
    expect(next.rollLog).toHaveLength(1);
  });

  it('writes the roll in the log', () => {
    const next = longRest(lethargy(), english, now, () => 0.5);

    expect(next.rollLog.map((entry) => entry.label)).toContain('Pool: 1d4 long rests, rolled 3');
  });

  it('is untouched by a short rest', () => {
    const next = shortRest(lethargy({ restsLeft: 2 }));

    expect(next.resources[0].spent).toBe(1);
    expect(next.resources[0].restsLeft).toBe(2);
  });
});

describe('longRest', () => {
  const after = () => longRest(rested(), english, now, () => 0);

  it('restores hit points and drops temporary ones', () => {
    expect(after().character.hp).toEqual({ max: 20, current: 20, temp: 0, hitDiceSpent: {} });
    expect(after().character.rests.long).toBe(1);
  });

  it('restores every pool, use and slot', () => {
    const next = after();
    expect(next.resources[0].spent).toBe(0);
    expect(next.uses[0].usesSpent).toBe(0);
    expect(next.spellSlots.map((entry) => entry.spent)).toEqual([0, 0]);
  });

  it('ends concentration and the effects that last until a rest or in rounds', () => {
    const next = after();
    expect(next.concentration).toBeNull();
    expect(next.activeEffects.map((entry) => entry.name)).toEqual(['Manual']);
  });

  it('resets the death saves and logs the rest', () => {
    const next = after();
    expect([next.combat.deathSaveSuccesses, next.combat.deathSaveFailures]).toEqual([0, 0]);
    expect(next.rollLog[0].messageKey).toBe('sheet.log.longRest');
  });

  it('writes a Spanish label and keeps the key', () => {
    const spanish = longRest(rested(), (message) => translate(ES, message), now, () => 0);
    expect(spanish.rollLog[0].label).not.toBe(after().rollLog[0].label);
    expect(spanish.rollLog[0].messageKey).toBe('sheet.log.longRest');
  });
});

describe('hit dice', () => {
  it('rolls the same dice from the same seed, within the die size', () => {
    const first = rollHitDice(3, 8, 2, seededRandom('hd'));
    const second = rollHitDice(3, 8, 2, seededRandom('hd'));
    expect(first).toEqual(second);
    expect(first.dice.every((die) => die.value >= 1 && die.value <= 8)).toBe(true);
  });

  it('heals each die plus the modifier, with a minimum of 1 hit point per die', () => {
    const low = rollHitDice(4, 6, -10, () => 0);
    expect(low.healed).toBe(4);
    const flat = rollHitDice(2, 6, 1, () => 0);
    expect(flat.healed).toBe(4);
  });

  it('heals up to the maximum and logs the dice', () => {
    const next = healFromHitDice(rested(), { 8: 2 }, 99, english, now);
    expect(next.character.hp.current).toBe(20);
    expect(next.rollLog[0].messageKey).toBe('sheet.log.hitDice');
    expect(next.rollLog[0].values).toEqual({ count: 2 });
  });
});

describe('rest actions', () => {
  const restore = action({
    ref: 'test/restore',
    trigger: 'short_rest',
    oncePer: 'long_rest',
    steps: [step({ kind: 'regain', resource: 'test/pool', amount: 2 })],
  });
  const withAction = () => deepFreeze({ ...rested(), actions: [restore, action({ trigger: 'long_rest' })] });

  it('lists the features a rest can run', () => {
    expect(restActions(withAction(), 'short_rest')).toEqual([restore]);
  });

  it('moves the counters and marks the feature used', () => {
    const sheet = withAction();
    const next = runRestAction(sheet, restore);
    expect(next.resources[0].spent).toBe(1);
    expect(restActionUsed(sheet, restore)).toBe(false);
    expect(restActionUsed(next, restore)).toBe(true);
  });

  it('runs a used feature no second time', () => {
    const next = runRestAction(withAction(), restore);
    expect(runRestAction(next, restore)).toBe(next);
  });

  it('is available again after the rest it names', () => {
    const next = runRestAction(withAction(), restore);
    expect(restActionUsed(next, restore)).toBe(true);
    expect(restActionUsed(longRest(next, english, now, () => 0), restore)).toBe(false);
  });

  it('restores the highest slots the budget allows', () => {
    const sorcerous = action({
      ref: 'test/slots',
      trigger: 'short_rest',
      steps: [],
      slotRestore: {
        pool: 'spellcasting',
        budgetKind: 'all',
        classRef: null,
        rounding: 'down',
        maxSlotLevel: 3,
      },
    });
    const sheet = deepFreeze({
      ...rested(),
      spellSlotMax: [
        { pool: 'spellcasting' as const, level: 1, max: 4 },
        { pool: 'spellcasting' as const, level: 3, max: 1 },
      ],
      spellSlots: [slot('spellcasting', 1, 4), slot('spellcasting', 3, 1)],
    });
    const next = runRestAction(sheet, sorcerous);
    expect(next.spellSlots.map((entry) => entry.spent)).toEqual([0, 0]);
  });
});


describe('purity', () => {
  it('reads no ambient randomness or clock', () => {
    for (const file of ['./sheetRest.ts', './sheetCombat.ts']) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      expect(source).not.toMatch(/Math\.random|Date\.now|new Date/);
    }
  });
});

describe('finishTurn', () => {
  it('ends the turn and gives back the riders used once a turn', async () => {
    const base = sheetWith();
    const sheet = sheetWith({ combat: { ...base.combat, turn: 2 } });
    const store = createSheetStore(
      {
        loadSheet: async () => sheet,
        loadCharacter: async () => null,
        saveCharacter: async () => 'test-uuid',
        saveCombatState: async () => {},
        getSettings: async () => ({ uiLocale: 'en', uiScheme: 'dark', uiAccent: 'ember' }),
      },
      'test-uuid'
    );
    await store.load();
    store.spend({ turn: new Set([1]), rest: new Set([2]) });

    finishTurn(store, english, () => 0);

    expect(store.state().sheet?.combat.turn).toBe(3);
    expect(store.state().spent).toEqual({ turn: new Set(), rest: new Set([2]) });
  });
});

describe('long rest', () => {
  it('lowers exhaustion by one level on a long rest', () => {
    const tired = (severity: number) =>
      sheetWith({ conditions: [{ condition: 'exhaustion', remainingRounds: null, severity }] });
    expect(longRest(tired(3), english, now, () => 0).conditions[0].severity).toBe(2);
    expect(longRest(tired(1), english, now, () => 0).conditions).toEqual([]);
  });
});
