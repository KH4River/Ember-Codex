import type { MessageKey } from '../i18n/en';
import type { Character, CharacterCreationRules, OriginChoices } from '../models/Character';
import { missingRequirements, softFindings } from './creationRequirements';
import { classChoiceFor, type CreationSources, type Translate } from './creationSources';
import { derivedHpMaxForClasses } from './derive';
import { creationHpBonus } from './hpBonus';

export type CreationMode = 'step-by-step' | 'quick-build' | 'premade';

/** The character on screen, with what is installed for it. */
export interface CreationSheet extends CreationSources {
  character: Character;
  rules: CharacterCreationRules;
  origins: OriginChoices;
}

export type FooterStatus =
  | { kind: 'noContent' | 'ready'; text: string }
  | { kind: 'missing' | 'unresolved'; text: string };

const MODE_LABELS: Record<CreationMode, MessageKey> = {
  'step-by-step': 'creation.mode.step',
  'quick-build': 'creation.mode.quick',
  premade: 'creation.mode.premade',
};

export function identityLine(sheet: CreationSheet): string {
  const { character, origins } = sheet;
  const species = origins.species.find((entry) => entry.ref === character.species);
  const background = origins.backgrounds.find((entry) => entry.ref === character.background);
  const parts: string[] = [];
  if (species !== undefined) parts.push(species.name);
  if (background !== undefined) parts.push(background.name);
  const classParts: string[] = [];
  for (const entry of character.classes) {
    const choice = classChoiceFor(sheet, entry.class);
    if (choice !== undefined) classParts.push(`${choice.name} ${entry.level}`);
  }
  if (classParts.length > 0) parts.push(classParts.join(' / '));
  return parts.join(' · ');
}

/** 2024: the first class die plus CON, then the fixed value for every other
 *  class level, including all levels of a second class. */
export function derivedHp(sheet: CreationSheet): number | null {
  const levels: { hitDie: number; level: number }[] = [];
  for (const entry of sheet.character.classes) {
    const choice = classChoiceFor(sheet, entry.class);
    if (choice === undefined) return null;
    levels.push({ hitDie: choice.hitDie, level: entry.level });
  }
  const base = derivedHpMaxForClasses(sheet.character, levels);
  if (base === null) return null;
  return base + creationHpBonus(sheet, sheet.character);
}

/** The creation page cannot offer a choice until a pack supplies the rows. */
export function hasContent(sheet: CreationSheet): boolean {
  return (
    sheet.origins.species.length > 0 &&
    sheet.origins.backgrounds.length > 0 &&
    sheet.classes.length > 0
  );
}

export function footerStatus(sheet: CreationSheet, t: Translate): FooterStatus {
  if (!hasContent(sheet)) {
    return { kind: 'noContent', text: t({ key: 'creation.installBeforeSave' }) };
  }
  const missing = missingRequirements(sheet, t);
  if (missing.length > 0) {
    return {
      kind: 'missing',
      text: t({ key: 'creation.stillNeeded', values: { missing: missing.join(', ') } }),
    };
  }
  const soft = softFindings(sheet, t);
  if (soft.length > 0) {
    return {
      kind: 'unresolved',
      text: t({ key: 'creation.unresolved', values: { missing: soft.join(', ') } }),
    };
  }
  return { kind: 'ready', text: t({ key: 'creation.ready' }) };
}

/** The button names what the player is about to accept. */
export function saveLabel(soft: readonly string[], busy: boolean, t: Translate): string {
  if (busy) return t({ key: 'creation.saving' });
  if (soft.length === 0) return t({ key: 'creation.save' });
  return t({ key: 'creation.saveUnresolved' });
}

export function draftName(character: Character, t: Translate): string {
  if (character.name !== '') return character.name;
  return t({ key: 'creation.draft.unnamed' });
}

export function modeLabel(mode: CreationMode | null, t: Translate): string {
  if (mode === null) return '';
  return t({ key: MODE_LABELS[mode] });
}
