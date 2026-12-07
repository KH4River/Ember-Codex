import {
  clearCharacterRows,
  findCharacterId,
  loadCharacter,
  writeCharacterLevelStep,
  writeCharacterRoot,
  writeCharacterRows,
} from '../db/repositories/characters';
import type { DatabasePort } from '../db/DatabasePort';
import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { Character } from '../models/Character';
import { resolveCharacter, type ResolvedCharacter } from './resolveCharacter';

/** Writes one character inside one transaction: nineteen tables, so a partial
 *  character is worse than none. The caller has already validated the file. */

type Translate = (message: MessageRef) => string;

const defaultTranslate: Translate = (message) => translate(EN, message);

export type CharacterWriteMode = 'replace' | 'keep-both';

/** The row that makes one level-up undoable. `snapshot` is the character JSON
 *  as it stood before the change. */
export interface LevelStep {
  classRef: string;
  fromLevel: number;
  toLevel: number;
  snapshot: string;
}

export interface WriteCharacterOptions {
  /** Replace updates the file's uuid in place. Keep-both writes a fresh v4
   *  uuid and leaves the stored character untouched. Omit to write the file's
   *  own uuid, which is what saving a new character does. */
  mode?: CharacterWriteMode;
  /** Appended in the same transaction as the rows. A caller that knows the step
   *  names it; otherwise a replace that raises exactly one class by one level is
   *  recorded from the stored character. */
  levelStep?: LevelStep;
}

export async function saveCharacter(
  port: DatabasePort,
  character: Character,
  options: WriteCharacterOptions = {},
  t: Translate = defaultTranslate,
): Promise<string> {
  const { resolved } = await resolveCharacter(port, character, t);
  return writeResolvedCharacter(port, character, resolved, options);
}

/** The transaction itself, for callers that resolved references already and
 *  must not do the lookups twice. */
export async function writeResolvedCharacter(
  port: DatabasePort,
  character: Character,
  resolved: ResolvedCharacter,
  options: WriteCharacterOptions = {},
): Promise<string> {
  const uuid = options.mode === 'keep-both' ? await freshUuid(port) : character.uuid;
  const toWrite: Character = { ...character, uuid };
  const existing = await findCharacterId(port, uuid);
  const levelStep = options.levelStep ?? (await inferredLevelStep(port, existing, toWrite));

  await port.exec('BEGIN');
  try {
    const characterId = await writeCharacterRoot(port, toWrite, resolved, existing);
    await clearCharacterRows(port, characterId);
    await writeCharacterRows(port, characterId, toWrite, resolved);
    if (levelStep !== undefined) {
      await writeCharacterLevelStep(port, characterId, levelStep);
    }
    await port.exec('COMMIT');
    return uuid;
  } catch (error) {
    await port.exec('ROLLBACK');
    throw error;
  }
}

/** The renderer contract's save takes no options, so the ordinary save path
 *  records a level step by comparing the stored character. A replace that
 *  changes exactly one class by exactly one level is a level-up; any other
 *  edit is a rewrite and leaves no undo row. */
async function inferredLevelStep(
  port: DatabasePort,
  existingId: number | undefined,
  next: Character,
): Promise<LevelStep | undefined> {
  if (existingId === undefined) return undefined;
  const previous = await loadCharacter(port, next.uuid);
  if (previous === undefined) return undefined;
  const change = singleLevelIncrease(previous, next);
  if (change === undefined) return undefined;
  return { ...change, snapshot: JSON.stringify(previous) };
}

function singleLevelIncrease(
  previous: Character,
  next: Character,
): { classRef: string; fromLevel: number; toLevel: number } | undefined {
  if (previous.classes.length !== next.classes.length) return undefined;
  let raised: { classRef: string; fromLevel: number; toLevel: number } | undefined;
  for (const entry of next.classes) {
    const before = previous.classes.find((candidate) => candidate.class === entry.class);
    if (before === undefined) return undefined;
    const difference = entry.level - before.level;
    if (difference === 0) continue;
    if (difference !== 1 || raised !== undefined) return undefined;
    raised = { classRef: entry.class, fromLevel: before.level, toLevel: entry.level };
  }
  return raised;
}

async function freshUuid(port: DatabasePort): Promise<string> {
  for (;;) {
    const uuid = crypto.randomUUID();
    if ((await findCharacterId(port, uuid)) === undefined) return uuid;
  }
}
