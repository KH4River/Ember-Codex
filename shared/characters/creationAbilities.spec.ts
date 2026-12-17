import { describe, expect, it } from 'vitest';

import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import { ABILITY_CODES, type CharacterAbility } from '../models/Character';
import {
  abilityCards,
  abilityNames,
  methodChange,
  standardOptions,
  manualScore,
  pointBuyStep,
  pointBuyTally,
  rolledScores,
  scoresForMethod,
  standardScore,
} from './creationAbilities';

const t = (message: MessageRef): string => translate(EN, message);

function scores(...bases: number[]): CharacterAbility[] {
  return ABILITY_CODES.map((ability, at) => ({ ability, base: bases[at], proficient: false }));
}

const array = scores(15, 14, 13, 12, 10, 8);
const allTens = scores(10, 10, 10, 10, 10, 10);
const spentOut = scores(15, 15, 15, 8, 8, 8);

function bases(next: CharacterAbility[] | null): number[] | undefined {
  return next?.map((entry) => entry.base);
}

describe('creationAbilities', () => {
  it('swaps two standard values', () => {
    expect(bases(standardScore(array, 'STR', '14'))).toEqual([14, 15, 13, 12, 10, 8]);
  });

  it('changes only the chosen ability when nobody holds the value', () => {
    expect(bases(standardScore(allTens, 'STR', '15'))).toEqual([15, 10, 10, 10, 10, 10]);
    expect(standardScore(array, 'STR', '11')).toBeNull();
  });

  it('caps a typed score under the background bonus', () => {
    const asi = [{ ability: 'STR' as const, bonus: 2 }];
    expect(bases(manualScore(allTens, asi, 'STR', '25'))?.[0]).toBe(18);
    expect(manualScore(allTens, [], 'STR', '')).toBeNull();
    expect(manualScore(allTens, [], 'STR', '2.5')).toBeNull();
  });

  it('refuses a point-buy step past the budget or the range', () => {
    expect(pointBuyStep(spentOut, 'INT', 1)).toBeNull();
    expect(pointBuyStep(spentOut, 'INT', -1)).toBeNull();
    expect(bases(pointBuyStep(spentOut, 'STR', -1))?.[0]).toBe(14);
    expect(pointBuyTally(spentOut)).toEqual({ spent: 27, left: 0 });
  });

  it('keeps scores a method can already read', () => {
    expect(scoresForMethod(array, 'standard')).toBeNull();
    expect(scoresForMethod(spentOut, 'point-buy')).toBeNull();
    expect(scoresForMethod(allTens, 'manual')).toBeNull();
    expect(bases(scoresForMethod(allTens, 'standard'))).toEqual([15, 14, 13, 12, 10, 8]);
    expect(bases(scoresForMethod(scores(18, 8, 8, 8, 8, 8), 'point-buy'))).toEqual([
      8, 8, 8, 8, 8, 8,
    ]);
  });

  it('rolls all six', () => {
    expect(bases(rolledScores(allTens, () => 0.99))).toEqual([18, 18, 18, 18, 18, 18]);
  });

  it('draws a card per ability', () => {
    const inputs = {
      abilities: allTens,
      backgroundAsi: [{ ability: 'STR' as const, bonus: 2 }],
      asiBonuses: [],
    };
    const [str, dex] = abilityCards(inputs, {}, t);

    expect(str).toMatchObject({
      ability: 'STR',
      name: 'Strength',
      shortName: 'STR',
      finalScore: 12,
      modifier: '+1',
      backgroundBonus: 2,
      asiBonus: 0,
      maxBase: 18,
      cost: 2,
      canRaise: true,
      canLower: true,
    });
    expect(dex.modifier).toBe('+0');
  });
});

describe('the method and its choices', () => {
  it('changes the method and the scores that no longer fit', () => {
    expect(methodChange(array, 'standard', 'standard')).toBeNull();
    expect(methodChange(array, 'standard', 'manual')).toEqual({
      method: 'manual',
      abilities: null,
    });
    expect(bases(methodChange(allTens, 'manual', 'point-buy')?.abilities ?? null)).toBeUndefined();
    expect(bases(methodChange(spentOut, 'manual', 'standard')?.abilities ?? null)).toEqual([
      15, 14, 13, 12, 10, 8,
    ]);
  });

  it('names who holds each standard value', () => {
    const options = standardOptions(array, 'STR', t);

    expect(options[0]).toEqual({ value: '15', label: '15' });
    expect(options[1]).toEqual({ value: '14', label: '14 (DEX)' });
  });

  it('maps the stored ability names by code', () => {
    expect(abilityNames([{ code: 'STR', name: 'Strength' }])).toEqual({ STR: 'Strength' });
  });
});
