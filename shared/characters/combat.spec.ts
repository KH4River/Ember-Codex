import { describe, expect, it } from 'vitest';

import {
  concentrationSaveDc,
  deathSaveState,
  durationFromProse,
  durationFromRounds,
  durationRoundsFromProse,
  durationToRounds,
  isInstantaneous,
  nextRound,
  nextTurn,
  recordDeathSave,
  resetDeathSaves,
  resolveDeathSave,
  resourceMax,
  resourceTotal,
  rollD20,
  rollDice,
  seededRandom,
  tickConditions,
  tickEffects,
} from './combat';
import type { D20Roll } from './combat';
import type { ActiveEffect } from '../models/Sheet';

const effect = (overrides: Partial<ActiveEffect>): ActiveEffect => ({
  id: 1,
  spell: null,
  feature: null,
  item: null,
  effect: null,
  name: 'Bless',
  durationKind: 'rounds',
  durationAmount: 10,
  remaining: 10,
  expiresOn: 'turn_end',
  concentration: false,
  note: null,
  startedRound: 1,
  ...overrides,
});

describe('combat engine', () => {
  it('converts minutes and hours to rounds', () => {
    expect(durationToRounds({ kind: 'minutes', amount: 1 })).toBe(10);
    expect(durationToRounds({ kind: 'hours', amount: 1 })).toBe(600);
    expect(durationToRounds({ kind: 'rounds', amount: 3 })).toBe(3);
    expect(durationToRounds({ kind: 'until_rest' })).toBeNull();
  });

  it('reads the duration a spell prints as prose', () => {
    expect(durationFromProse('Concentration, up to 1 minute')).toEqual({
      kind: 'minutes',
      amount: 1,
      expiresOn: 'turn_end',
    });
    expect(durationFromProse('10 minutes')).toEqual({
      kind: 'minutes',
      amount: 10,
      expiresOn: 'turn_end',
    });
    expect(durationFromProse('1 round')).toEqual({
      kind: 'rounds',
      amount: 1,
      expiresOn: 'turn_end',
    });
    expect(durationFromProse('8 hours')).toEqual({
      kind: 'hours',
      amount: 8,
      expiresOn: 'turn_end',
    });
    expect(durationFromProse('Until dispelled')).toEqual({ kind: 'until_dispelled' });
    expect(durationFromProse('Permanent')).toEqual({ kind: 'permanent' });
    expect(durationFromProse('Instantaneous')).toBeNull();
    expect(isInstantaneous('Instantaneous')).toBe(true);
    expect(isInstantaneous('Concentration, up to 1 minute')).toBe(false);
  });

  it('reads the duration the Spanish edition prints as prose', () => {
    expect(durationFromProse('Concentración, hasta 1 minuto')).toEqual({
      kind: 'minutes',
      amount: 1,
      expiresOn: 'turn_end',
    });
    expect(durationFromProse('Concentración, hasta 10 minutos')).toEqual({
      kind: 'minutes',
      amount: 10,
      expiresOn: 'turn_end',
    });
    expect(durationFromProse('Concentración, hasta 6 asaltos')).toEqual({
      kind: 'rounds',
      amount: 6,
      expiresOn: 'turn_end',
    });
    expect(durationFromProse('Concentración, hasta 2 horas')).toEqual({
      kind: 'hours',
      amount: 2,
      expiresOn: 'turn_end',
    });
    expect(durationFromProse('Hasta que sea disipado')).toEqual({ kind: 'until_dispelled' });
    expect(durationFromProse('Hasta que sea disipado o se active')).toEqual({
      kind: 'until_dispelled',
    });
    expect(durationFromProse('Permanente')).toEqual({ kind: 'permanent' });
    expect(durationFromProse('Especial')).toBeNull();
    expect(isInstantaneous('Instantáneo')).toBe(true);
    expect(isInstantaneous('Concentración, hasta 1 minuto')).toBe(false);
  });

  it('turns a printed duration into the rounds the tracker uses', () => {
    expect(durationRoundsFromProse('Concentración, hasta 1 minuto')).toBe(10);
    expect(durationRoundsFromProse('6 asaltos')).toBe(6);
    expect(durationRoundsFromProse('Hasta que sea disipado')).toBeNull();
    expect(durationRoundsFromProse('Instantaneous')).toBeNull();
    expect(durationFromRounds(10)).toEqual({
      kind: 'rounds',
      amount: 10,
      expiresOn: 'turn_end',
    });
  });

  it('ticks only the boundary the effect names', () => {
    const effects = [
      effect({ id: 1, expiresOn: 'turn_end', remaining: 2 }),
      effect({ id: 2, expiresOn: 'turn_start', remaining: 2 }),
      effect({ id: 3, expiresOn: 'turn_end', remaining: 1 }),
      effect({ id: 4, expiresOn: 'turn_end', remaining: null, durationKind: 'until_rest' }),
    ];
    const ticked = tickEffects(effects, 'turn_end');
    expect(ticked.remaining.map((entry) => entry.id)).toEqual([1, 2, 4]);
    expect(ticked.expired.map((entry) => entry.id)).toEqual([3]);
    expect(ticked.remaining.find((entry) => entry.id === 1)?.remaining).toBe(1);
  });

  it('counts a timed condition down at the end of a turn', () => {
    const ticked = tickConditions([
      { condition: 'frightened', remainingRounds: null, severity: 1 },
      { condition: 'marked', remainingRounds: 2, severity: 1 },
      { condition: 'prone', remainingRounds: 1, severity: 1 },
    ]);

    expect(ticked.remaining).toEqual([
      { condition: 'frightened', remainingRounds: null, severity: 1 },
      { condition: 'marked', remainingRounds: 1, severity: 1 },
    ]);
    expect(ticked.expired.map((condition) => condition.condition)).toEqual(['prone']);
  });

  it('uses max(10, half damage) for a concentration save', () => {
    expect(concentrationSaveDc(1)).toBe(10);
    expect(concentrationSaveDc(21)).toBe(10);
    expect(concentrationSaveDc(22)).toBe(11);
  });

  it('caps the concentration save DC at 30', () => {
    expect(concentrationSaveDc(60)).toBe(30);
    expect(concentrationSaveDc(200)).toBe(30);
  });

  it('advances the player-controlled clock', () => {
    expect(nextTurn({ round: 1, turn: 0, active: true, deathSaveSuccesses: 0, deathSaveFailures: 0 }).turn).toBe(1);
    expect(nextRound({ round: 1, turn: 3, active: true, deathSaveSuccesses: 0, deathSaveFailures: 0 })).toMatchObject({
      round: 2,
      turn: 0,
    });
  });

  it('sums resource terms and falls back to manual', () => {
    const context = {
      classLevel: () => 5,
      characterLevel: 6,
      abilityModifier: () => 3,
      proficiencyBonus: 3,
    };
    expect(
      resourceMax(
        [
          { kind: 'class_level', multiplier: 2 },
          { kind: 'constant', amount: 1 },
        ],
        context,
      ),
    ).toBe(11);
    expect(resourceMax([{ kind: 'manual' }], context)).toBeNull();
  });

  it('reads a uses table at the owner level and applies the floor', () => {
    const context = {
      classLevel: () => 7,
      characterLevel: 7,
      abilityModifier: () => 3,
      proficiencyBonus: 3,
    };
    const table = [
      { level: 1, max: 2 },
      { level: 4, max: 3 },
      { level: 10, max: 4 },
    ];

    expect(
      resourceTotal(
        { terms: [], maxByLevel: table, minimum: 0, level: 7 },
        context,
      ),
    ).toBe(3);
    expect(
      resourceTotal(
        { terms: [], maxByLevel: table, minimum: 0, level: 12 },
        context,
      ),
    ).toBe(4);
    expect(
      resourceTotal(
        {
          terms: [{ kind: 'ability_modifier', ability: 'CHA' }],
          maxByLevel: [],
          minimum: 1,
          level: 1,
        },
        { ...context, abilityModifier: () => -1 },
      ),
    ).toBe(1);
    expect(
      resourceTotal(
        { terms: [{ kind: 'manual' }], maxByLevel: [], minimum: 0, level: 1 },
        context,
      ),
    ).toBeNull();
  });

  it('rolls dice from an injected source', () => {
    const roll = rollDice('2d6+3', seededRandom('test'));
    expect(roll).not.toBeNull();
    expect(roll!.dice).toHaveLength(2);
    expect(roll!.total).toBe(roll!.dice[0] + roll!.dice[1] + 3);
    expect(rollDice('two dice')).toBeNull();
    expect(rollDice('70')).toEqual({ dice: [], total: 70 });
  });

  it('keeps the higher or lower d20 for advantage and disadvantage', () => {
    let value = 0;
    const random = () => {
      value += 0.1;
      return value;
    };
    const advantage = rollD20(4, 'advantage', random);
    expect(advantage.natural).toBe(Math.max(...advantage.dice));
    const disadvantage = rollD20(4, 'disadvantage', random);
    expect(disadvantage.natural).toBe(Math.min(...disadvantage.dice));
  });
});

describe('death saves', () => {
  const d20 = (natural: number): D20Roll => ({
    dice: [natural],
    natural,
    total: natural,
    advantage: false,
    disadvantage: false,
  });

  it('succeeds on a 10 or better and fails below it, with no ability', () => {
    expect(resolveDeathSave({ successes: 0, failures: 0 }, d20(10))).toMatchObject({
      successes: 1,
      failures: 0,
      code: 'success',
    });
    expect(resolveDeathSave({ successes: 0, failures: 0 }, d20(9))).toMatchObject({
      successes: 0,
      failures: 1,
      code: 'failure',
    });
  });

  it('counts a natural 1 as two failures', () => {
    expect(resolveDeathSave({ successes: 0, failures: 1 }, d20(1))).toMatchObject({
      failures: 3,
      code: 'natural1',
    });
  });

  it('brings the character back at 1 hit point on a natural 20', () => {
    expect(resolveDeathSave({ successes: 2, failures: 2 }, d20(20))).toMatchObject({
      successes: 0,
      hitPoints: 1,
      code: 'natural20',
    });
  });

  it('names the third success Stable and the third failure Dead', () => {
    expect(resolveDeathSave({ successes: 2, failures: 0 }, d20(12)).code).toBe('stable');
    expect(resolveDeathSave({ successes: 0, failures: 2 }, d20(4)).code).toBe('dead');
  });

  it('turns three successes into stable and three failures into dead', () => {
    expect(deathSaveState({ successes: 2, failures: 2 })).toBe('rolling');
    expect(deathSaveState({ successes: 3, failures: 0 })).toBe('stable');
    expect(deathSaveState({ successes: 0, failures: 3 })).toBe('dead');
    expect(deathSaveState({ successes: 3, failures: 3 })).toBe('dead');
  });

  it('restarts the saves when damage breaks a stable character', () => {
    expect(recordDeathSave({ successes: 3, failures: 0 }, 'failure')).toEqual({
      successes: 0,
      failures: 1,
    });
  });

  it('caps a manual count at three and clears both on healing', () => {
    expect(recordDeathSave({ successes: 3, failures: 3 }, 'success')).toEqual({
      successes: 3,
      failures: 3,
    });
    expect(resetDeathSaves()).toEqual({ successes: 0, failures: 0 });
  });
});
