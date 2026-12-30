import { describe, expect, it } from 'vitest';

import type { AbilityCode } from '../models/ContentPack';
import type { SkillSummary } from '../models/Sheet';
import { toolCheckSkills } from './toolChecks';

const skill = (
  ref: string,
  ability: AbilityCode,
  proficient = true,
  expertise = false,
): SkillSummary => ({ ref, name: ref, ability, proficient, expertise, modifier: 0 });

const HERBALISM = { ref: 'srd/herbalism-kit', name: 'Herbalism Kit', ability: 'INT' as const };

const refs = (skills: readonly SkillSummary[]): string[] =>
  toolCheckSkills(HERBALISM, skills).map((entry) => entry.ref);

describe('toolCheckSkills', () => {
  it("lists the skills on the tool's ability first, each group in sheet order", () => {
    const skills = [skill('medicine', 'WIS'), skill('nature', 'INT'), skill('arcana', 'INT')];
    expect(refs(skills)).toEqual(['nature', 'arcana', 'medicine']);
  });

  it('leaves out a skill the character has no proficiency in', () => {
    expect(refs([skill('nature', 'INT', false), skill('medicine', 'WIS')])).toEqual(['medicine']);
  });

  it('counts expertise without the proficient flag', () => {
    expect(refs([skill('nature', 'INT', false, true)])).toEqual(['nature']);
  });

  it("treats a pack's own skill like any other", () => {
    const skills = [skill('medicine', 'WIS'), skill('my-pack/herblore', 'INT')];
    expect(refs(skills)).toEqual(['my-pack/herblore', 'medicine']);
  });
});
