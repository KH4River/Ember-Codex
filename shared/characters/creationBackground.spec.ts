import { describe, expect, it } from 'vitest';

import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import { ABILITY_CODES, type CharacterBackgroundAsi } from '../models/Character';
import {
  applyBonus,
  bonusView,
  chosenOriginFeat,
  chooseDistribution,
  givePlusTwo,
  originFeatRows,
  toggleBonus,
  type BonusState,
} from './creationBackground';

const t = (message: MessageRef): string => translate(EN, message);

const abilities = ABILITY_CODES.map((ability) => ({ ability, base: 10, proficient: false }));
const state: BonusState = {
  abilities,
  backgroundAbilities: ['DEX', 'CON', 'WIS'],
  asi: [],
  chosen: null,
};
const even: CharacterBackgroundAsi[] = [
  { ability: 'DEX', bonus: 1 },
  { ability: 'CON', bonus: 1 },
  { ability: 'WIS', bonus: 1 },
];
const legacy: CharacterBackgroundAsi[] = [{ ability: 'DEX', bonus: 2 }, even[1], even[2]];

describe('creationBackground', () => {
  it('keeps +2/+1 when only the +1 is left', () => {
    const view = bonusView({ ...state, asi: [{ ability: 'DEX', bonus: 1 }] }, t);

    expect(view.distribution).toBe('2/1');
  });

  it('reads three stored +1 bonuses as +1/+1/+1', () => {
    expect(bonusView({ ...state, asi: even }, t).distribution).toBe('1/1/1');
  });

  it('keeps a legacy +2/+1/+1 on screen with both repairs', () => {
    const view = bonusView({ ...state, asi: legacy }, t);

    expect(view.legacy).toBe(true);
    expect(view.canPlusTwo && view.canEven).toBe(true);
    expect(chooseDistribution({ ...state, asi: legacy }, '2/1', t)).toEqual({
      asi: [
        { ability: 'DEX', bonus: 2 },
        { ability: 'CON', bonus: 1 },
      ],
      chosen: '2/1',
    });
    expect(chooseDistribution({ ...state, asi: legacy }, '1/1/1', t)).toEqual({
      asi: even,
      chosen: '1/1/1',
    });
  });

  it('remembers a shape chosen before any bonus', () => {
    expect(chooseDistribution(state, '1/1/1', t)).toEqual({ asi: null, chosen: '1/1/1' });
  });

  it('gives +2 first and stops at the shape', () => {
    expect(toggleBonus(state, 'DEX', true, t)).toEqual({
      asi: [{ ability: 'DEX', bonus: 2 }],
      chosen: null,
    });
    const full = { ...state, asi: legacy.slice(0, 2) };
    expect(toggleBonus(full, 'WIS', true, t)).toBeNull();
    expect(bonusView(full, t).rows.map((row) => [row.checked, row.disabled])).toEqual([
      [true, false],
      [true, false],
      [false, true],
    ]);
  });

  it('offers which of two takes the +2', () => {
    const two = { ...state, asi: legacy.slice(0, 2) };

    expect(bonusView(two, t).plusTwo).toEqual([
      { ability: 'DEX', name: 'DEX', checked: true, disabled: false },
      { ability: 'CON', name: 'CON', checked: false, disabled: false },
    ]);
    expect(givePlusTwo(two, 'CON', t)).toEqual({
      asi: [
        { ability: 'DEX', bonus: 1 },
        { ability: 'CON', bonus: 2 },
      ],
      chosen: null,
    });
  });

  it('warns when a bonus would pass 20', () => {
    const high = abilities.map((entry) => ({ ...entry, base: 19 }));

    expect(toggleBonus({ ...state, abilities: high }, 'DEX', true, t)).toEqual({
      warning: expect.stringContaining('20'),
    });
  });

  it('writes the background feat row, or none', () => {
    expect(originFeatRows('pack/alert')).toEqual([{ feat: 'pack/alert', origin: 'background' }]);
    expect(originFeatRows(null)).toEqual([]);
  });
});

describe('applyBonus', () => {
  const memory = { chosen: null, warning: 'old' };

  it('keeps the picked shape and clears the warning', () => {
    const result = applyBonus(memory, { asi: null, chosen: '1/1/1' });

    expect(result).toEqual({ memory: { chosen: '1/1/1', warning: null }, asi: null });
  });

  it('shows a refusal and changes nothing', () => {
    expect(applyBonus(memory, { warning: 'no' })).toEqual({
      memory: { chosen: null, warning: 'no' },
      asi: null,
    });
    expect(applyBonus(memory, null)).toEqual({ memory, asi: null });
  });

  it('reads the chosen origin feat', () => {
    expect(chosenOriginFeat([{ feat: 'a/b', origin: 'background' }])).toBe('a/b');
    expect(chosenOriginFeat([])).toBeNull();
  });
});
