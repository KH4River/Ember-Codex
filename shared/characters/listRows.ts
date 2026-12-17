import type { DatabaseApi } from '../api/DatabaseApi';
import type { CharacterSummary } from '../models/Character';
import type { SheetData } from '../models/Sheet';
import { deriveSheet } from './derive';

export function classText({ classes }: CharacterSummary): string {
  if (classes.length === 1) {
    return classes[0].name;
  }
  return classes.map(({ name, level }) => `${name} ${level}`).join(' / ');
}

function unaccented(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function folded(text: string): string {
  return unaccented(text).toLowerCase();
}

/** A name is not a path: anything it cannot hold becomes `_`. */
export function characterFileName(name: string): string {
  const safe = unaccented(name).replace(/[^A-Za-z0-9._-]/g, '_');
  if (!/[A-Za-z0-9]/.test(safe)) {
    return 'character.json';
  }
  return `${safe}.json`;
}

export function matching(characters: CharacterSummary[], query: string): CharacterSummary[] {
  const wanted = folded(query.trim());
  return characters.filter((character) =>
    [character.name, classText(character), character.species].some((value) =>
      folded(value).includes(wanted)
    )
  );
}

/** The two numbers a preview shows beyond what the list row already knows. */
export function previewStats(sheet: SheetData) {
  return {
    armourClass: deriveSheet(sheet).armourClass,
    hp: sheet.character.hp.current,
    maxHp: sheet.character.hp.max,
  };
}

/** The preview numbers of every listed character, by uuid. */
export async function previewStatsOf(
  api: Pick<DatabaseApi, 'loadSheet'>,
  characters: readonly CharacterSummary[]
) {
  const stats = new Map<string, ReturnType<typeof previewStats>>();
  for (const { uuid } of characters) {
    const sheet = await api.loadSheet(uuid);
    if (sheet !== null) stats.set(uuid, previewStats(sheet));
  }
  return stats;
}
