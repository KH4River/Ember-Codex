import type { AbilityCode, ArmourType, PackClass, WeaponCategory } from '../models/ContentPack';
import type { ClassTable } from './classTable';
import { joinLines, squeeze } from './prose';
import type { DraftNote, Line } from './types';

export type TraitValues = Partial<Pick<PackClass,
  'hitDie' | 'savingThrows' | 'skillChoice' | 'weaponCategories' | 'armourTypes'>>;
export type TableValues = Partial<Pick<PackClass,
  'cantripCounts' | 'preparedCounts' | 'spellSlots' | 'grants' | 'martialDieByLevel'>>
  & Pick<PackClass, 'castingProgression' | 'slotRecovery'>;

type Trait = 'hitDie' | 'savingThrows' | 'skillChoice' | 'weaponCategories' | 'armourTypes';

/** Each label as it starts a row of the core traits table, without spaces. */
const LABELS = [
  'primaryability', 'hitpointdie', 'savingthrow', 'skillproficiencies', 'weaponproficiencies',
  'toolproficiencies', 'armortraining', 'startingequipment',
];

export const ABILITIES: [string, AbilityCode][] = [
  ['strength', 'STR'], ['dexterity', 'DEX'], ['constitution', 'CON'],
  ['intelligence', 'INT'], ['wisdom', 'WIS'], ['charisma', 'CHA'],
];

export function readTraits(lines: Line[], skills: string[]): { values: TraitValues; notes: DraftNote[] } {
  const rows = splitByLabel(squeeze(joinLines(lines)));
  const values: TraitValues = {};
  const notes: DraftNote[] = [];
  const readers: Record<Trait, () => TraitValues[Trait] | undefined> = {
    hitDie: () => hitDie(rows.get('hitpointdie')),
    savingThrows: () => savingThrows(rows.get('savingthrow')),
    skillChoice: () => skillChoice(rows.get('skillproficiencies'), skills),
    weaponCategories: () => weapons(rows.get('weaponproficiencies')),
    armourTypes: () => armour(rows.get('armortraining')),
  };
  for (const [field, read] of Object.entries(readers) as [Trait, () => TraitValues[Trait]][]) {
    const value = read();
    if (value === undefined) {
      notes.push({ kind: 'not-found', field });
    } else {
      Object.assign(values, { [field]: value });
    }
  }
  return { values, notes };
}

/** The text after each label, up to the next label found. */
export function splitByLabel(text: string): Map<string, string> {
  const found = LABELS.map((label) => ({ label, at: text.indexOf(label) }))
    .filter(({ at }) => at !== -1)
    .sort((a, b) => a.at - b.at);
  return new Map(found.map(({ label, at }, i) => [label, text.slice(at + label.length, found[i + 1]?.at)]));
}

function hitDie(row: string | undefined): PackClass['hitDie'] | undefined {
  const sides = /d(12|10|8|6)/.exec((row ?? '').replace(/dlo/g, 'd10').replace(/dl(?=\d)/g, 'd1'))?.[1];
  if (!sides) {
    return undefined;
  }
  return Number(sides) as PackClass['hitDie'];
}

function savingThrows(row: string | undefined): AbilityCode[] | undefined {
  const found = ABILITIES.filter(([name]) => row?.includes(name)).map(([, code]) => code);
  if (found.length === 0) {
    return undefined;
  }
  return found;
}

function skillChoice(row: string | undefined, skills: string[]): PackClass['skillChoice'] {
  const choose = /choose(?:any)?(\d)/.exec(row ?? '')?.[1];
  if (!row || !choose) {
    return undefined;
  }
  let from = skills;
  if (!/chooseany/.test(row)) {
    from = skills.filter((skill) => row.includes(skill.replaceAll('-', '')));
  }
  return { choose: Number(choose), from: from.map((skill) => `srd-5.2.1/${skill}`) };
}

function weapons(row: string | undefined): WeaponCategory[] | undefined {
  if (row === undefined) {
    return undefined;
  }
  const kinds = (['simple', 'martial'] as const).filter((kind) => row.includes(kind));
  return kinds.flatMap((kind): WeaponCategory[] => [`${kind}_melee`, `${kind}_ranged`]);
}

export function armour(row: string | undefined): ArmourType[] | undefined {
  if (row === undefined) {
    return undefined;
  }
  const worn: [string, ArmourType][] = [['light', 'light'], ['medium', 'medium'], ['heavy', 'heavy'], ['shield', 'shield']];
  return worn.filter(([word]) => row.includes(word)).map(([, type]) => type);
}

export function readTableFields(table: ClassTable): TableValues {
  // A scan leaves stray digits on a header, and gaps between equal numbers.
  const columns = table.columns.map(({ name, values }) =>
    ({ name: squeeze(name).replace(/(?<=\p{L})\d+$/u, ''), values: filled(values) }));
  const column = (name: string) => columns.find((candidate) => candidate.name === name)?.values;
  const values: TableValues = { ...slots(column, slotColumns(columns)) };
  const cantrips = counted(column('cantrips'));
  if (cantrips.length > 0) {
    values.cantripCounts = cantrips.map(([level, count]) => ({ level, cantrips: count }));
  }
  const prepared = counted(column('preparedspells'));
  if (prepared.length > 0) {
    values.preparedCounts = prepared.map(([level, count]) => ({ level, maxPrepared: count }));
  }
  const dice = dieRises(column('martialarts'));
  if (dice.length > 0) {
    values.martialDieByLevel = dice;
  }
  const grants = [...masteryRises(column('weaponmastery')), ...featLevels(table.features)];
  if (grants.length > 0) {
    values.grants = grants;
  }
  return values;
}

/** The levels that carry a number, each with its number. */
function counted(values: string[] | undefined): [number, number][] {
  return (values ?? []).flatMap((value, index): [number, number][] => {
    const count = Number(value);
    if (!count) {
      return [];
    }
    return [[index + 1, count]];
  });
}

/** A mastery opens at each level the column's number rises. */
function masteryRises(values: string[] | undefined): NonNullable<PackClass['grants']> {
  let held = 0;
  return counted(values).flatMap(([level, count]) => {
    const opens = count - held;
    held = count;
    if (opens <= 0) {
      return [];
    }
    return [{ level, kind: 'weapon_mastery', opens }];
  });
}

/** The die grows at each level the column's changes. */
function dieRises(values: string[] | undefined): NonNullable<PackClass['martialDieByLevel']> {
  let held = 0;
  return (values ?? []).flatMap((value, index) => {
    const dieSides = Number(/d(\d+)/.exec(squeeze(value).replace(/dlo/, 'd10').replace(/dl(?=\d)/, 'd1'))?.[1] ?? held);
    if (dieSides === held) {
      return [];
    }
    held = dieSides;
    return [{ level: index + 1, dieSides }];
  });
}

type Column = (name: string) => string[] | undefined;

/** A blank after a value is that value unless the next one is higher: counts
 *  never drop, and a scan loses lone digits. */
function filled(values: string[]): string[] {
  const read: string[] = [];
  values.forEach((value, i) => {
    const before = read[i - 1];
    const after = values.slice(i + 1).find(Boolean);
    if (!value && before && (!after || after === before)) {
      read.push(before);
    } else {
      read.push(value);
    }
  });
  return read;
}

/** The slot columns in level order. Where their headers were not read as the
 *  digits 1 to 9, they are the columns after the prepared spells. */
function slotColumns(columns: { name: string; values: string[] }[]): (string[] | undefined)[] {
  const digits = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((level) =>
    columns.find((column) => column.name === String(level))?.values);
  const prepared = columns.findIndex((column) => column.name === 'preparedspells');
  if (digits.every(Boolean) || prepared === -1) {
    return digits;
  }
  return columns.slice(prepared + 1, prepared + 10).map((column) => column.values);
}

function slots(column: Column, byLevel: (string[] | undefined)[]): TableValues {
  const pactLevels = column('slotlevel');
  if (pactLevels) {
    const spellSlots = counted(column('spellslots'))
      .map(([level, slotCount]) => ({ level, slotLevel: Number(pactLevels[level - 1]), slotCount }))
      .filter((slot) => slot.slotLevel >= 1 && slot.slotLevel <= 9);
    return { castingProgression: 'pact', slotRecovery: 'short_rest', spellSlots };
  }
  const spellSlots = byLevel
    .flatMap((values, i) => counted(values).map(([level, slotCount]) => ({ level, slotLevel: i + 1, slotCount })))
    .sort((a, b) => a.level - b.level || a.slotLevel - b.slotLevel);
  if (spellSlots.length === 0) {
    return { castingProgression: 'none', slotRecovery: null };
  }
  let castingProgression: PackClass['castingProgression'] = 'half';
  if (spellSlots.some((slot) => slot.slotLevel > 5)) {
    castingProgression = 'full';
  }
  return { castingProgression, slotRecovery: 'long_rest', spellSlots };
}

function featLevels(features: string[]): NonNullable<PackClass['grants']> {
  return features.flatMap((text, index) => {
    const level = index + 1;
    const squeezed = squeeze(text);
    if (squeezed.includes('abilityscoreimprovement')) {
      return [{ level, kind: 'asi_or_feat', opens: 1 }];
    }
    if (squeezed.includes('epicboon')) {
      return [{ level, kind: 'epic_boon', opens: 1 }];
    }
    return [];
  });
}
