import { Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';

import { CharactersService } from '@/characters/characters.service';
import type { CharacterSummary } from '@/models/Character';

/** The characters stored on this device. Opening one hands the edit route its
 *  uuid; the creation page loads the rest. */
@Component({
  selector: 'app-character-list-page',
  imports: [MatButtonModule, RouterLink],
  templateUrl: './character-list-page.html',
  styleUrl: './character-list-page.scss',
})
export class CharacterListPage {
  private readonly charactersService = inject(CharactersService);

  readonly characters = signal<CharacterSummary[]>([]);
  readonly problems = signal<string[]>([]);
  readonly notice = signal<string | null>(null);
  readonly busy = signal(false);

  constructor() {
    void this.load();
  }

  async exportCharacter(character: CharacterSummary): Promise<void> {
    this.busy.set(true);
    this.problems.set([]);
    this.notice.set(null);
    try {
      if (await this.charactersService.export(character.uuid, character.name)) {
        this.notice.set(`Exported "${character.name}".`);
      }
    } catch (error) {
      this.problems.set([errorMessage(error)]);
    } finally {
      this.busy.set(false);
    }
  }

  private async load(): Promise<void> {
    try {
      this.characters.set(await this.charactersService.list());
    } catch (error) {
      this.problems.set([errorMessage(error)]);
    }
  }
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return 'the character operation failed';
}
