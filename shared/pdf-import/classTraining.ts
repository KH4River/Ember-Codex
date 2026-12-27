import type {
  AbilityCode, PackClass, PackMulticlassTraits, PackProficiencyChoice, PackTool, WeaponCategory, WeaponProperty,
} from '../models/ContentPack';
import { ABILITIES, armour, splitByLabel } from './classFields';
import { joinLines, slugLetters, squeeze } from './prose';
import type { DraftNote, Line } from './types';

/** What a class trains in beyond its armour and weapons, and what it brings to
 *  a character of another class. */

export type TrainingValues = Partial<Pick<PackClass,
  'multiclassPrereqs' | 'masteryRequirements' | 'tools' | 'toolChoice'>>;
type ToolValues = Pick<TrainingValues, 'tools' | 'toolChoice'>;

const PREREQ_SCORE = 13;
const COUNTS: Record<string, number> = { one: 1, two: 2, three: 3 };
const INSTRUMENTS = new Set(['bagpipes', 'drum', 'dulcimer', 'flute', 'lute', 'lyre', 'horn', 'pan-flute', 'shawm', 'viol']);
const PROPERTIES: WeaponProperty[] = ['finesse', 'light', 'heavy', 'reach', 'thrown', 'versatile'];
const MARTIAL: WeaponCategory[] = ['martial_melee', 'martial_ranged'];

export function readTraining(lines: Line[], tools: PackTool[]): { values: TrainingValues; notes: DraftNote[] } {
  const rows = splitByLabel(squeeze(joinLines(lines)));
  const values: TrainingValues = {};
  const notes: DraftNote[] = [];
  const prereqs = multiclassPrereqs(rows.get('primaryability') ?? '');
  if (prereqs.length > 0) {
    values.multiclassPrereqs = prereqs;
  } else {
    notes.push({ kind: 'unread-text', field: 'multiclassPrereqs' });
  }
  const limited = masteryRequirements(rows.get('weaponproficiencies') ?? '');
  if (limited.length > 0) {
    values.masteryRequirements = limited;
  } else if (/propert/.test(rows.get('weaponproficiencies') ?? '')) {
    notes.push({ kind: 'unread-text', field: 'masteryRequirements' });
  }
  const written = rows.get('toolproficiencies');
  if (written !== undefined) {
    const trained = readTools(written, tools);
    Object.assign(values, trained);
    if (Object.keys(trained).length === 0) {
      notes.push({ kind: 'unread-text', field: 'tools' });
    }
  }
  return { values, notes };
}

/** "Strength or Dexterity" is one group of two, "Strength and Charisma" two of one. */
function multiclassPrereqs(row: string): NonNullable<PackClass['multiclassPrereqs']> {
  const named = ABILITIES.filter(([name]) => row.includes(name)).sort(([a], [b]) => row.indexOf(a) - row.indexOf(b));
  const codes = named.map(([, code]) => code);
  const group = (from: AbilityCode[]) => ({ choose: 1, minScore: PREREQ_SCORE, from });
  if (named.length > 1 && row.includes(`or${named.at(-1)![0]}`)) {
    return [group(codes)];
  }
  return codes.map((code) => group([code]));
}

/** "Martial weapons that have the Finesse or Light property". */
function masteryRequirements(row: string): NonNullable<PackClass['masteryRequirements']> {
  const written = /martialweaponsthathavethe(.*?)property/.exec(row)?.[1] ?? '';
  const properties = PROPERTIES.filter((property) => written.includes(property));
  if (properties.length === 0) {
    return [];
  }
  return MARTIAL.map((category) => ({ category, properties }));
}

function readTools(written: string, tools: PackTool[]): ToolValues {
  const refs = (wanted: PackTool[]) => wanted.map(({ key }) => `srd-5.2.1/${key}`);
  const from: PackTool[] = [];
  if (/artisan.?stools/.test(written)) {
    from.push(...tools.filter((tool) => tool.isArtisan));
  }
  if (written.includes('musicalinstrument')) {
    from.push(...tools.filter((tool) => INSTRUMENTS.has(tool.key)));
  }
  if (from.length > 0) {
    const count = /\d|one|two|three/.exec(written)?.[0] ?? 'one';
    return { toolChoice: { choose: COUNTS[count] ?? Number(count), from: refs(from) } };
  }
  const letters = slugLetters(written);
  const named = tools.filter((tool) => letters.includes(slugLetters(tool.name)));
  if (named.length === 0) {
    return {};
  }
  return { tools: refs(named).map((tool) => ({ tool })) };
}

/** The sentence under "As a Multiclass Character", undefined where it was lost. */
export function readMulticlass(
  lines: Line[], skillChoice: PackProficiencyChoice | undefined, tools: PackTool[],
): PackMulticlassTraits | undefined {
  const text = squeeze(joinLines(lines));
  const written = /hitpointdie(.*?)(?:gainthe|$)/.exec(text)?.[1];
  if (written === undefined) {
    return undefined;
  }
  const traits: PackMulticlassTraits = {};
  const worn = armour(/trainingwith(.*)/.exec(written)?.[1] ?? '') ?? [];
  if (worn.length > 0) {
    traits.armourTypes = worn;
  }
  if (written.includes('martialweapons')) {
    traits.weaponCategories = MARTIAL;
  }
  const skills = /proficiencyin(one|two|three)skill/.exec(written)?.[1];
  if (skills && skillChoice) {
    traits.skillChoice = { ...skillChoice, choose: COUNTS[skills]! };
  }
  const handled = /proficiencywith((?!martial).*?)(?:,|andtraining|$)/.exec(written.replace(/proficiencywithmartialweapons,?/, ''))?.[1];
  return { ...traits, ...readTools(handled ?? '', tools) };
}
