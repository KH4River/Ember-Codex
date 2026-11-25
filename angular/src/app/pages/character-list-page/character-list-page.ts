import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { CharactersService } from '@/characters/characters.service';
import type { CharacterSummary } from '@/models/Character';

/** The characters stored on this device. Opening one hands the edit route its
 *  uuid; the creation page loads the rest. */
@Component({
  selector: 'app-character-list-page',
  imports: [RouterLink],
  templateUrl: './character-list-page.html',
  styleUrl: './character-list-page.scss',
})
export class CharacterListPage {
  private readonly charactersService = inject(CharactersService);

  readonly characters = signal<CharacterSummary[]>([]);
  readonly problems = signal<string[]>([]);

  constructor() {
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      this.characters.set(await this.charactersService.list());
    } catch (error) {
      this.problems.set([error instanceof Error ? error.message : 'could not read characters']);
    }
  }
}
