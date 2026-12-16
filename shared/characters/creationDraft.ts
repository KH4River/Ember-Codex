import type { Character, CharacterCreationRules } from '../models/Character';
import type { CreationMode } from './creationSummary';

export interface CharacterDraft {
  character: Character;
  rules: CharacterCreationRules;
  mode: CreationMode;
  step: number;
  updatedAt: number;
}

/** The one place a draft is kept, per app. A draft is not a character: it never
 *  reaches SQLite and is never listed on the character page. */
export interface DraftStorage {
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
  remove(): Promise<void>;
}

export function parseDraft(text: string | null): CharacterDraft | null {
  if (text === null) return null;
  try {
    const parsed = JSON.parse(text) as CharacterDraft | null;
    if (typeof parsed?.character?.uuid !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}
