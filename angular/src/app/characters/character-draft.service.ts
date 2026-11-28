import { Injectable } from '@angular/core';

import type { Character, CharacterCreationRules } from '@/models/Character';

export interface CharacterDraft {
  character: Character;
  rules: CharacterCreationRules;
  mode: string;
  step: number;
  updatedAt: number;
}

const DRAFT_KEY = 'ember-codex.character-draft.v1';
const DEBOUNCE_MS = 300;

/** One unfinished character kept in the renderer. A draft is not a character:
 *  it never reaches SQLite and is never listed on the character page. */
@Injectable({ providedIn: 'root' })
export class CharacterDraftService {
  private timer: ReturnType<typeof setTimeout> | null = null;

  load(): CharacterDraft | null {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (raw === null) return null;
    try {
      const parsed = JSON.parse(raw) as CharacterDraft;
      if (typeof parsed?.character?.uuid !== 'string') return null;
      return parsed;
    } catch {
      return null;
    }
  }

  save(draft: CharacterDraft): void {
    this.cancelTimer();
    this.timer = setTimeout(() => {
      localStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({ ...draft, updatedAt: Date.now() }),
      );
      this.timer = null;
    }, DEBOUNCE_MS);
  }

  clear(): void {
    this.cancelTimer();
    localStorage.removeItem(DRAFT_KEY);
  }

  private cancelTimer(): void {
    if (this.timer === null) return;
    clearTimeout(this.timer);
    this.timer = null;
  }
}
