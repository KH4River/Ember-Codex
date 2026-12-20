import { Injectable } from '@angular/core';

import type { DraftStorage } from '@/characters/creationDraft';

const DRAFT_KEY = 'ember-codex.character-draft.v1';

/** The desktop's draft, kept in the renderer. */
@Injectable({ providedIn: 'root' })
export class CharacterDraftService implements DraftStorage {
  async read(): Promise<string | null> {
    return localStorage.getItem(DRAFT_KEY);
  }

  async write(text: string): Promise<void> {
    localStorage.setItem(DRAFT_KEY, text);
  }

  async remove(): Promise<void> {
    localStorage.removeItem(DRAFT_KEY);
  }
}
