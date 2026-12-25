import { readFileSync } from 'node:fs';

import { EN } from '../i18n/en';
import { ES } from '../i18n/es';
import { renderDisplay, text, translate, type DisplayText } from '../i18n/messages';
import type { ActionCost, ActiveEffect, SheetData } from '../models/Sheet';
import { action, concentrating, deepFreeze, sheetWith, spell, step } from '../testing/sheet-fixture';
import {
  addCondition,
  applyAction,
  applyCost,
  applyEffect,
  endConcentration,
  endEffect,
  endTurn,
  removeCondition,
  resetTurns,
  withAppliedCondition,
  withConcentrationDuration,
  withoutConcentration,
} from './sheetCombat';

const NOW = Date.parse('2026-12-12T12:00:00Z');
const now = () => NOW;
const english = (message: Parameters<typeof translate>[1]) => translate(EN, message);
const render = (value: DisplayText) => renderDisplay(EN, value);

const effect = (overrides: Partial<ActiveEffect> = {}): ActiveEffect => ({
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

describe('resetTurns', () => {
  it('restarts the counters and nothing else', () => {
    const base = sheetWith();
    const sheet = deepFreeze(sheetWith({ combat: { ...base.combat, round: 4, turn: 2, active: true } }));
    const next = resetTurns(sheet);
    expect([next.combat.round, next.combat.turn, next.combat.active]).toEqual([0, 0, true]);
  });
});

describe('endTurn', () => {
  it('advances the turn counter', () => {
    expect(endTurn(deepFreeze(sheetWith()), english, now).combat.turn).toBe(1);
  });

  it('counts an effect down and logs it when it ends', () => {
    const sheet = deepFreeze(
      sheetWith({
        activeEffects: [effect({ id: 1, name: 'Long', remaining: 3 }), effect({ id: 2, name: 'Short', remaining: 1 })],
      }),
    );
    const next = endTurn(sheet, english, now);
    expect(next.activeEffects.map((entry) => [entry.name, entry.remaining])).toEqual([['Long', 2]]);
    expect(next.rollLog[0].messageKey).toBe('sheet.log.ended');
    expect(next.rollLog[0].values).toEqual({ name: 'Short' });
  });

  it('counts a condition down and names it in the log', () => {
    const sheet = deepFreeze(
      sheetWith({ conditions: [{ condition: 'srd/poisoned', remainingRounds: 1, severity: 1 }] }),
    );
    const next = endTurn(sheet, english, now);
    expect(next.conditions).toEqual([]);
    expect(next.rollLog[0].values).toEqual({ name: 'Poisoned' });
  });

  it('counts concentration down with its effect', () => {
    const sheet = deepFreeze(
      sheetWith({
        concentration: { ...concentrating('Bless'), remaining: 3 },
        activeEffects: [effect({ name: 'Bless', concentration: true, remaining: 3 })],
      }),
    );
    expect(endTurn(sheet, english, now).concentration?.remaining).toBe(2);
  });

  it('ends concentration when its effect runs out', () => {
    const sheet = deepFreeze(
      sheetWith({
        concentration: { ...concentrating('Bless'), remaining: 1 },
        activeEffects: [effect({ name: 'Bless', concentration: true, remaining: 1 })],
      }),
    );
    expect(endTurn(sheet, english, now).concentration).toBeNull();
  });

  it('counts a concentration with no effect row down on its own', () => {
    const held = deepFreeze(sheetWith({ concentration: { ...concentrating('Bless'), remaining: 2 } }));
    expect(endTurn(held, english, now).concentration?.remaining).toBe(1);
    const last = deepFreeze(sheetWith({ concentration: { ...concentrating('Bless'), remaining: 1 } }));
    expect(endTurn(last, english, now).concentration).toBeNull();
  });
});

describe('endConcentration', () => {
  const held = () =>
    deepFreeze(
      sheetWith({
        concentration: concentrating('Bless'),
        activeEffects: [effect({ name: 'Bless', concentration: true }), effect({ id: 2, name: 'Other' })],
      }),
    );

  it('drops the state and the effect that carried it, and logs it', () => {
    const next = endConcentration(held(), english, now);
    expect(next.concentration).toBeNull();
    expect(next.activeEffects.map((entry) => entry.name)).toEqual(['Other']);
    expect(next.rollLog[0].messageKey).toBe('sheet.log.endedConcentration');
  });

  it('logs nothing when nothing was held', () => {
    expect(endConcentration(deepFreeze(sheetWith()), english, now).rollLog).toEqual([]);
  });

  it('writes a Spanish label and keeps the key', () => {
    const spanish = endConcentration(held(), (m) => translate(ES, m), now);
    expect(spanish.rollLog[0].label).not.toBe(endConcentration(held(), english, now).rollLog[0].label);
    expect(spanish.rollLog[0].messageKey).toBe('sheet.log.endedConcentration');
  });
});

describe('withConcentrationDuration', () => {
  const sheetFor = (durationRounds: number | null, duration: string) =>
    deepFreeze(
      sheetWith({
        concentration: { ...concentrating('Bless'), spell: 'test/spell', remaining: null },
        activeEffects: [effect({ name: 'Bless', concentration: true, remaining: null })],
        spells: [spell({ durationRounds, duration })],
      }),
    );

  it('gives a round-less concentration the spell’s stored count', () => {
    const next = withConcentrationDuration(sheetFor(10, 'Concentration, up to 1 minute'));
    expect(next.concentration?.remaining).toBe(10);
    expect(next.activeEffects[0].remaining).toBe(10);
  });

  it('reads the prose when no count is stored', () => {
    const next = withConcentrationDuration(sheetFor(null, 'Concentration, up to 1 minute'));
    expect(next.concentration?.remaining).toBe(10);
  });

  it('returns the same sheet when there is nothing to repair', () => {
    const plain = deepFreeze(sheetWith());
    expect(withConcentrationDuration(plain)).toBe(plain);
    const counted = deepFreeze(sheetWith({ concentration: concentrating('Bless') }));
    expect(withConcentrationDuration(counted)).toBe(counted);
  });
});

describe('withAppliedCondition', () => {
  const rows = [{ condition: 'srd/poisoned', remainingRounds: 3, severity: 1 }];

  it('adds a new condition with the step’s countdown', () => {
    const next = withAppliedCondition(rows, 'srd/prone', 5);
    expect(next[1]).toEqual({ condition: 'srd/prone', remainingRounds: 5, severity: 1 });
  });

  it('keeps the longer count, and an indefinite one stays indefinite', () => {
    expect(withAppliedCondition(rows, 'srd/poisoned', 5)[0].remainingRounds).toBe(5);
    expect(withAppliedCondition(rows, 'srd/poisoned', 1)[0].remainingRounds).toBe(3);
    expect(withAppliedCondition(rows, 'srd/poisoned', null)[0].remainingRounds).toBeNull();
  });

  it('changes nothing for a step with no condition', () => {
    expect(withAppliedCondition(rows, null, 4)).toEqual(rows);
  });
});

describe('editing status', () => {
  it('adds a condition once, with no duration', () => {
    const once = addCondition(deepFreeze(sheetWith()), 'srd/poisoned', english, now);
    const twice = addCondition(deepFreeze(once), 'srd/poisoned', english, now);
    expect(twice.conditions).toEqual([
      { condition: 'srd/poisoned', remainingRounds: null, severity: 1 },
    ]);
  });

  it('ends concentration when a condition that includes Incapacitated is added', () => {
    const held = sheetWith({ concentration: concentrating('Bless') });
    expect(addCondition(held, 'stunned', english, now).concentration).toBeNull();
    expect(addCondition(held, 'unconscious', english, now).concentration).toBeNull();
    expect(addCondition(held, 'poisoned', english, now).concentration).not.toBeNull();
  });

  it('adds a level of exhaustion each time and removes one level at a time', () => {
    let sheet = sheetWith();
    sheet = addCondition(sheet, 'exhaustion', english, now);
    sheet = addCondition(sheet, 'exhaustion', english, now);
    expect(sheet.conditions).toEqual([{ condition: 'exhaustion', remainingRounds: null, severity: 2 }]);
    sheet = removeCondition(sheet, 'exhaustion');
    expect(sheet.conditions[0].severity).toBe(1);
    expect(removeCondition(sheet, 'exhaustion').conditions).toEqual([]);
  });

  it('kills at the sixth level of exhaustion', () => {
    let sheet = sheetWith();
    for (let level = 0; level < 5; level += 1) sheet = addCondition(sheet, 'exhaustion', english, now);
    expect(sheet.combat.deathSaveFailures).toBe(0);
    sheet = addCondition(sheet, 'exhaustion', english, now);
    expect(sheet.conditions[0].severity).toBe(6);
    expect(sheet.combat.deathSaveFailures).toBe(3);
    expect(addCondition(sheet, 'exhaustion', english, now).conditions[0].severity).toBe(6);
  });

  it('removes only the condition named', () => {
    const sheet = deepFreeze(
      addCondition(addCondition(sheetWith(), 'srd/poisoned', english, now), 'srd/prone', english, now),
    );
    expect(removeCondition(sheet, 'srd/poisoned').conditions.map((entry) => entry.condition)).toEqual([
      'srd/prone',
    ]);
  });

  it('ends one effect and logs it', () => {
    const sheet = deepFreeze(
      sheetWith({ activeEffects: [effect({ id: 1, name: 'Rage' }), effect({ id: 2, name: 'Haste' })] }),
    );
    const next = endEffect(sheet, 1, english, now);
    expect(next.activeEffects.map((entry) => entry.id)).toEqual([2]);
    expect(next.rollLog[0].values).toEqual({ name: 'Rage' });
  });

  it('ends the concentration with a concentration effect', () => {
    const sheet = deepFreeze(
      sheetWith({
        concentration: concentrating('Bless'),
        activeEffects: [effect({ id: 1, name: 'Bless', concentration: true })],
      }),
    );
    const next = endEffect(sheet, 1, english, now);
    expect(next.concentration).toBeNull();
    expect(next.activeEffects).toEqual([]);
    expect(next.rollLog[0].messageKey).toBe('sheet.log.endedConcentration');
  });

  it('changes nothing for an effect it does not hold', () => {
    const sheet = deepFreeze(sheetWith({ activeEffects: [effect({ id: 1 })] }));
    expect(endEffect(sheet, 9, english, now)).toBe(sheet);
  });
});

describe('applyEffect', () => {
  const bless = action({ name: text('Bless'), ownerKind: 'spell', owner: 'test/bless' });
  const concentrationStep = step({
    kind: 'apply_effect',
    concentration: true,
    duration: { kind: 'minutes', amount: 1 },
  });

  it('starts a window with the step’s duration and the action’s provenance', () => {
    const next = applyEffect(deepFreeze(sheetWith()), bless, concentrationStep, render, english, now);
    expect(next.activeEffects[0]).toMatchObject({
      id: 1,
      name: 'Bless',
      spell: 'test/bless',
      remaining: 10,
      concentration: true,
    });
    expect(next.concentration).toMatchObject({ name: 'Bless', remaining: 10 });
    expect(next.rollLog[0].messageKey).toBe('sheet.log.applied');
  });

  it('replaces the concentration already held and numbers the next id', () => {
    const sheet = deepFreeze(
      sheetWith({
        concentration: concentrating('Haste'),
        activeEffects: [effect({ id: 7, name: 'Haste', concentration: true })],
      }),
    );
    const next = applyEffect(sheet, bless, concentrationStep, render, english, now);
    expect(next.activeEffects.map((entry) => [entry.id, entry.name])).toEqual([[8, 'Bless']]);
  });

  it('adds the condition the step names', () => {
    const poison = step({ kind: 'apply_effect', condition: 'srd/poisoned' });
    const next = applyEffect(deepFreeze(sheetWith()), bless, poison, render, english, now);
    expect(next.conditions.map((entry) => entry.condition)).toEqual(['srd/poisoned']);
  });
});

describe('applyCost', () => {
  const cost = (overrides: Partial<ActionCost>): ActionCost => ({
    kind: 'resource',
    label: [],
    resource: null,
    level: null,
    amount: 1,
    pool: null,
    ...overrides,
  });

  it('spends a slot of the named level in the named pool', () => {
    const next = applyCost(deepFreeze(sheetWith()), cost({ kind: 'spell_slot', level: 3, pool: 'pact' }));
    expect(next.spellSlots[0]).toMatchObject({ pool: 'pact', slotLevel: 3, spent: 1 });
  });

  it('leaves the sheet alone for a cost it does not track', () => {
    const sheet = deepFreeze(sheetWith());
    expect(applyCost(sheet, cost({ kind: 'resource', resource: null }))).toBe(sheet);
  });
});

describe('applyAction', () => {
  const base = sheetWith();
  const sheet: SheetData = deepFreeze(
    sheetWith({
      character: {
        ...base.character,
        items: [{ item: 'test/arrow', quantity: 2, equipped: false, attuned: false }],
      },
    }),
  );
  const fire = action({ ammunition: 'test/arrow' });

  it('logs the entries and spends ammunition for an attack', () => {
    const entries = [{ ...endConcentration(sheet, english, now).rollLog[0] }];
    const next = applyAction(sheet, fire, step({ kind: 'attack' }), entries, [], render, english, now);
    expect(next.character.items[0].quantity).toBe(1);
    expect(next.rollLog).toHaveLength(1);
  });

  it('starts the effects the cast declares beside its step', () => {
    const bless = action({ name: text('Bless') });
    const start = step({ kind: 'apply_effect', concentration: true });
    const next = applyAction(sheet, bless, step({ kind: 'note' }), [], [start], render, english, now);
    expect(next.activeEffects.map((entry) => entry.name)).toEqual(['Bless']);
  });
});

describe('withoutConcentration', () => {
  it('drops the effect that was held and keeps the rest', () => {
    const effects = [effect({ name: 'Bless', concentration: true }), effect({ id: 2, name: 'Bless' })];
    expect(withoutConcentration(effects, { name: 'Bless' }).map((entry) => entry.id)).toEqual([2]);
    expect(withoutConcentration(effects, null)).toHaveLength(2);
  });
});

describe('purity', () => {
  it('reads no ambient randomness or clock', () => {
    const source = readFileSync(new URL('./sheetCombat.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/Math\.random|Date\.now|new Date/);
  });
});
