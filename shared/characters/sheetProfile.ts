import type { MessageKey } from '../i18n/en';
import { languageLabel, toolLabel } from '../i18n/vocabulary';
import type { CharacterIdentity } from '../models/Character';
import type { Ref } from '../models/ContentPack';
import type { SheetData, SheetWeaponLimit } from '../models/Sheet';
import type { Translate } from '../packs/diagnostics';
import { hasXpForNextLevel, xpToNextLevel } from './experience';
import { ARMOUR_LABELS, WEAPON_LABELS, WEAPON_PROPERTY_NAMES } from './sheetText';
import { classLine, totalLevel } from './sheetViews';

export interface LabelledValue {
  label: string;
  value: string;
}

export interface LabelledList {
  label: string;
  values: string[];
}

const IDENTITY_LABELS: [keyof CharacterIdentity, MessageKey][] = [
  ['alignment', 'details.identity.alignment'],
  ['appearance', 'details.identity.appearance'],
  ['personalityTraits', 'details.identity.personality'],
  ['ideals', 'details.identity.ideals'],
  ['bonds', 'details.identity.bonds'],
  ['flaws', 'details.identity.flaws'],
  ['backstory', 'details.identity.backstory'],
];

/** Only the fields the player filled in. */
export function identityRows(sheet: SheetData, t: Translate): LabelledValue[] {
  const identity = sheet.character.identity;
  return IDENTITY_LABELS.map(([field, key]) => ({
    label: t({ key }),
    value: identity[field] ?? '',
  })).filter((row) => row.value.trim() !== '');
}

export function experienceText(sheet: SheetData, t: Translate): string {
  const xp = sheet.character.experiencePoints;
  if (xp === null || xp === undefined) return t({ key: 'sheet.milestone' });
  return t({ key: 'sheet.experienceValue', values: { xp } });
}

/** What the XP total means for the next level: the XP still missing, or that
 *  there is enough. Null for milestone levelling and at level 20. It only
 *  informs; the level never changes by itself. */
export function experienceNotice(sheet: SheetData, t: Translate): string | null {
  const xp = sheet.character.experiencePoints;
  if (xp === null || xp === undefined) return null;
  const level = totalLevel(sheet);
  const missing = xpToNextLevel(xp, level);
  if (missing === null) return null;
  if (hasXpForNextLevel(xp, level)) {
    return t({ key: 'sheet.xpReady', values: { level: level + 1 } });
  }
  return t({ key: 'sheet.xpToNext', values: { xp: missing, level: level + 1 } });
}

/** The XP field: a whole number above 0, or null when there is nothing to add. */
export function experienceAmount(text: string): number | null {
  const amount = Number(text);
  if (!Number.isInteger(amount) || amount <= 0) return null;
  return amount;
}

/** Adds to the XP total, or takes from it with a negative amount, never below
 *  0. Milestone levelling has no total to change. */
export function changeExperience(sheet: SheetData, amount: number): SheetData {
  const { experiencePoints } = sheet.character;
  if (experiencePoints === null) return sheet;
  return {
    ...sheet,
    character: { ...sheet.character, experiencePoints: Math.max(0, experiencePoints + amount) },
  };
}

export interface ToolRow {
  ref: Ref;
  label: string;
  canRoll: boolean;
}

/** The trained tools, each with whether it can be rolled. */
export function toolRows(sheet: SheetData, t: Translate): ToolRow[] {
  return sheet.training.tools.map((tool) => ({
    ref: tool.ref,
    label: toolLabel(tool.ref, tool.name, t),
    canRoll: tool.ability !== null,
  }));
}

/** Armour, weapons and languages; an empty group is left out. Tools are drawn
 *  from `toolRows`, since they roll. */
export function trainingRows(sheet: SheetData, t: Translate): LabelledList[] {
  const training = sheet.training;
  return [
    {
      label: t({ key: 'sheet.training.armour' }),
      values: training.armourTypes.map((type) => t({ key: ARMOUR_LABELS[type] })),
    },
    {
      label: t({ key: 'sheet.training.weapons' }),
      values: [
        ...training.weaponCategories.map((code) => t({ key: WEAPON_LABELS[code] })),
        ...training.weaponLimits.map((limit) => limitedWeaponLabel(limit, t)),
      ],
    },
    {
      label: t({ key: 'sheet.training.languages' }),
      values: training.languages.map((entry) => languageLabel(entry.ref, entry.name, t)),
    },
  ].filter((row) => row.values.length > 0);
}

function limitedWeaponLabel(limit: SheetWeaponLimit, t: Translate): string {
  const names = limit.properties.map((property) => {
    const key = WEAPON_PROPERTY_NAMES[property];
    if (key === undefined) return property;
    return t({ key });
  });
  return t({
    key: 'sheet.training.weaponLimit',
    values: {
      category: t({ key: WEAPON_LABELS[limit.category] }),
      properties: names.join(t({ key: 'sheet.training.propertyOr' })),
    },
  });
}

export function canLevelUp(sheet: SheetData): boolean {
  return canLevelUpAt(totalLevel(sheet));
}

/** The same answer for a list row, which holds only the total level. */
export function canLevelUpAt(level: number): boolean {
  return level > 0 && level < 20;
}

/** The one-line header: "Level 3 Wizard", or the class line when multiclass. */
export function levelAndClass(sheet: SheetData, t: Translate): string {
  const level = t({ key: 'sheet.level', values: { level: totalLevel(sheet) } });
  if (sheet.classes.length === 1) return `${level} ${sheet.classes[0].name}`;
  return classLine(sheet) ?? level;
}
