import { describe, expect, it } from 'vitest';

import {
  concentrationSaveDc,
  durationToRounds,
  nextRound,
  nextTurn,
  resourceMax,
  resourceTotal,
  rollD20,
  rollDice,
  seededRandom,
  tickEffects,
} from './combat';
import type { ActiveEffect } from '../models/Sheet';

const effect = (overrides: Partial<ActiveEffect>): ActiveEffect => ({
  id: 1,
  spell: null,
  feature: null,
  item: null,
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

  it('uses max(10, half damage) for a concentration save', () => {
    expect(concentrationSaveDc(1)).toBe(10);
    expect(concentrationSaveDc(21)).toBe(10);
    expect(concentrationSaveDc(22)).toBe(11);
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
