import { describe, expect, it } from 'vitest';

import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { CharacterIdentity, CharacterSkill, ProficiencyPlan } from '../models/Character';
import {
  conditionRows,
  identityWith,
  languageRows,
  openProficiencyCount,
  skillGroup,
  toggleCondition,
  toggleLanguage,
  toggleSkill,
  toggleTool,
} from './creationDetails';

const t = (message: MessageRef): string => translate(EN, message);

const choice = (ref: string) => ({ ref, name: ref });
const plan: ProficiencyPlan = {
  grantedSkills: [choice('pack/granted')],
  skillChoice: { choose: 1, from: [choice('pack/history'), choice('pack/nature')] },
  grantedTools: [],
  toolChoice: null,
  armourTypes: [],
  weaponCategories: [],
};
const skill = (ref: string, expertise = false): CharacterSkill => ({
  skill: ref,
  proficient: true,
  expertise,
});

describe('creationDetails', () => {
  describe('a skill a feature owns that the class pool offers too', () => {
    const wide: ProficiencyPlan = {
      ...plan,
      skillChoice: { choose: 1, from: [choice('pack/history'), choice('pack/nature'), choice('pack/stealth')] },
    };
    const held = [skill('pack/granted'), skill('pack/stealth')];

    it('does not use up the class pick, so the player can still choose one', () => {
      expect(toggleSkill(wide, held, 'pack/history', true, ['pack/stealth'])).not.toBeNull();
      expect(toggleSkill(wide, held, 'pack/history', true)).toBeNull();
    });

    it('leaves the class pick open and the other rows enabled', () => {
      const group = skillGroup(wide, held, ['pack/stealth'], [], t);

      expect(group.choice?.actual).toBe(0);
      expect(group.choice?.rows.find((row) => row.ref === 'pack/history')?.disabled).toBe(false);
    });
  });

  it('refuses a skill past the count and a removed grant', () => {
    const full = [skill('pack/granted'), skill('pack/history')];

    expect(toggleSkill(plan, full, 'pack/nature', true)).toBeNull();
    expect(toggleSkill(plan, full, 'pack/granted', false)).toBeNull();
    expect(toggleSkill(plan, full, 'pack/unoffered', true)).toBeNull();
    expect(toggleTool(plan, [], 'pack/dice', true)).toBeNull();
  });

  it('keeps expertise through a toggle', () => {
    const next = toggleSkill(plan, [skill('pack/kept', true)], 'pack/history', true);

    expect(next).toEqual([skill('pack/granted'), skill('pack/kept', true), skill('pack/history')]);
  });

  it('draws the grants, the counted pool and what nothing offers', () => {
    const held = [skill('pack/granted'), skill('pack/history'), skill('pack/old')];
    const group = skillGroup(plan, held, [], [], t);

    expect(group.granted).toEqual([
      { ref: 'pack/granted', name: 'pack/granted', checked: true, disabled: true },
    ]);
    expect(group.choice?.actual).toBe(1);
    expect(group.choice?.rows.map((row) => [row.checked, row.disabled])).toEqual([
      [true, false],
      [false, true],
    ]);
    expect(group.other.map((row) => row.ref)).toEqual(['pack/old']);
    expect(skillGroup(plan, held, ['pack/old'], [], t).other).toEqual([]);
  });

  it('ticks held languages and conditions', () => {
    const content = [choice('pack/a'), choice('pack/b')];

    expect(languageRows(content, [{ language: 'pack/a' }], t).map((row) => row.checked)).toEqual([
      true,
      false,
    ]);
    expect(
      conditionRows(content, toggleCondition([], 'pack/b', true), t).map((row) => row.checked)
    ).toEqual([false, true]);
    expect(toggleLanguage([{ language: 'pack/a' }], 'pack/a', true)).toBeNull();
    expect(toggleLanguage([{ language: 'pack/a' }], 'pack/a', false)).toEqual([]);
  });

  it('stores an emptied identity box as null', () => {
    const identity = { ideals: 'old' } as CharacterIdentity;

    expect(identityWith(identity, 'ideals', '').ideals).toBeNull();
    expect(identityWith(identity, 'bonds', 'new').bonds).toBe('new');
  });

  it('counts the proficiencies still to choose', () => {
    const group = { granted: [], other: [] };
    const two = { ...group, choice: { choose: 2, actual: 1, rows: [] } };

    expect(openProficiencyCount([two, { ...group, choice: null }, two])).toBe(2);
  });
});
