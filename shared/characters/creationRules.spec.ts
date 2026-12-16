import { describe, expect, it } from 'vitest';

import { emptyCharacter } from './emptyCharacter';
import { initialRules, parseOverride, rulesOf, withRules } from './creationRules';

describe('creation rules', () => {
  it('keeps XP under xp levelling and none under milestones', () => {
    const character = { ...emptyCharacter('u'), experiencePoints: 900 };
    expect(withRules(character, initialRules()).experiencePoints).toBe(900);
    const milestone = withRules(character, { ...initialRules(), levelingType: 'milestone' });
    expect(milestone.experiencePoints).toBeNull();
    expect(rulesOf(milestone).levelingType).toBe('milestone');
  });

  it('reads back what it wrote', () => {
    const rules = { ...initialRules(), hpType: 'rolled' as const, speedOverride: 40 };
    expect(rulesOf(withRules(emptyCharacter('u'), rules))).toEqual(rules);
  });

  it('reads an override field', () => {
    expect(parseOverride('')).toBeUndefined();
    expect(parseOverride('-1')).toBeNull();
    expect(parseOverride('x')).toBeNull();
    expect(parseOverride('15.7')).toBe(15);
  });
});
