import { describe, expect, it } from 'vitest';

import { emptyCharacter } from './emptyCharacter';
import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import {
  experienceImplied,
  initialRules,
  parseExperience,
  parseOverride,
  rulesOf,
  withRules,
} from './creationRules';

const t = (message: MessageRef): string => translate(EN, message);

describe('creation rules', () => {
  it('keeps what the rules screen does not carry', () => {
    const character = emptyCharacter('u');
    character.rules.rollPreferences = { weapon_attack: 'always' };
    character.rules.shortcuts = ['spells', 'inventory'];

    const written = withRules(character, initialRules()).rules;

    expect(written.rollPreferences).toEqual({ weapon_attack: 'always' });
    expect(written.shortcuts).toEqual(['spells', 'inventory']);
  });

  it('keeps XP under xp levelling and none under milestones', () => {
    const character = { ...emptyCharacter('u'), experiencePoints: 900 };
    expect(withRules(character, initialRules()).experiencePoints).toBe(900);
    const milestone = withRules(character, { ...initialRules(), levelingType: 'milestone' });
    expect(milestone.experiencePoints).toBeNull();
    expect(rulesOf(milestone).levelingType).toBe('milestone');
  });

  it('reads back what it wrote', () => {
    const rules = {
      ...initialRules(),
      hpType: 'rolled' as const,
      speedOverride: 40,
      experiencePoints: 0,
    };
    expect(rulesOf(withRules(emptyCharacter('u'), rules))).toEqual(rules);
  });

  it('reads an override field', () => {
    expect(parseOverride('')).toBeUndefined();
    expect(parseOverride('-1')).toBeNull();
    expect(parseOverride('x')).toBeNull();
    expect(parseOverride('15.7')).toBe(15);
  });

  it('applies an entered XP total', () => {
    const rules = { ...initialRules(), experiencePoints: 2700 };
    expect(withRules(emptyCharacter('u'), rules).experiencePoints).toBe(2700);
  });

  it('starts a character joining XP levelling at the minimum of its level', () => {
    const base = emptyCharacter('u');
    const level3 = { ...base, experiencePoints: null, classes: [{ ...base.classes[0], level: 3 }] };
    expect(withRules(level3, initialRules()).experiencePoints).toBe(900);
  });

  it('reads the XP field and names the level it implies', () => {
    expect(parseExperience('')).toBe(0);
    expect(parseExperience('-5')).toBeNull();
    expect(parseExperience('300.9')).toBe(300);
    expect(experienceImplied(100, t)).toBe('This total is level 1. 200 XP to level 2.');
    expect(experienceImplied(355000, t)).toBe('This total is level 20.');
  });
});
