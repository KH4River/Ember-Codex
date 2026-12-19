import type { AbilityCode } from '../models/ContentPack';
import type { SheetData, SheetDerived } from '../models/Sheet';
import type { Translate } from '../packs/diagnostics';
import { abilityGroups } from './sheetViews';

/** Physical abilities first, then mental ones, each in the order the 2024 sheet
 *  prints them. */
export const BUBBLE_ORDER: readonly AbilityCode[] = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'];

/** The first three of the order are the left column of the saves. */
const PHYSICAL_COUNT = 3;

export type ProficiencyDot = 'none' | 'proficient' | 'expertise';

type AbilityGroup = ReturnType<typeof abilityGroups>[number];
type AbilityGroupSkill = AbilityGroup['skills'][number];

export interface AbilityBubble {
  ability: AbilityCode;
  name: string;
  score: number;
  modifier: number;
}

export interface SaveCell {
  ability: AbilityCode;
  name: string;
  bonus: number;
  dot: 'none' | 'proficient';
}

/** The existing skill row, plus the dot its proficiency draws. */
export type SkillCell = AbilityGroupSkill & { dot: ProficiencyDot };

export interface SkillGroup {
  ability: AbilityCode;
  name: string;
  modifier: number;
  skills: SkillCell[];
}

export interface AbilityLayout {
  bubbles: AbilityBubble[];
  saves: { left: SaveCell[]; right: SaveCell[] };
  skillGroups: SkillGroup[];
}

function skillDot(skill: AbilityGroupSkill): ProficiencyDot {
  if (skill.expertise) return 'expertise';
  if (skill.proficient) return 'proficient';
  return 'none';
}

function saveCell(group: AbilityGroup): SaveCell {
  let dot: SaveCell['dot'] = 'none';
  if (group.proficient) dot = 'proficient';
  return { ability: group.ability, name: group.name, bonus: group.save, dot };
}

/** The abilities as the phone draws them: six bubbles, the saves in two
 *  columns read top to bottom, and the skills under the ability they use. */
export function abilityLayout(sheet: SheetData, derived: SheetDerived, t: Translate): AbilityLayout {
  const groups = abilityGroups(sheet, derived, t);
  const ordered = BUBBLE_ORDER.map((ability) => groups.find((group) => group.ability === ability)).filter(
    (group): group is AbilityGroup => group !== undefined,
  );
  const saves = ordered.map(saveCell);
  return {
    bubbles: ordered.map((group) => ({
      ability: group.ability,
      name: group.name,
      score: group.score,
      modifier: group.modifier,
    })),
    saves: { left: saves.slice(0, PHYSICAL_COUNT), right: saves.slice(PHYSICAL_COUNT) },
    skillGroups: ordered
      .filter((group) => group.skills.length > 0)
      .map((group) => ({
        ability: group.ability,
        name: group.name,
        modifier: group.modifier,
        skills: group.skills.map((skill) => ({ ...skill, dot: skillDot(skill) })),
      })),
  };
}
