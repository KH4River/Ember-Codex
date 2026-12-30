import type { SheetTool, SkillSummary } from '../models/Sheet';

/** The proficient or expert skills that may give a tool check Advantage: those
 *  on the tool's ability first, then the rest, each group in the order given. */
export function toolCheckSkills(tool: SheetTool, skills: readonly SkillSummary[]): SkillSummary[] {
  const trained = skills.filter((skill) => skill.proficient || skill.expertise);
  return [
    ...trained.filter((skill) => skill.ability === tool.ability),
    ...trained.filter((skill) => skill.ability !== tool.ability),
  ];
}
