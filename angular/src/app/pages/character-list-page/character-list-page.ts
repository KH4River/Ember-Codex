import { Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';

import type { CharacterImportResult } from '@/api/DatabaseApi';
import { CharactersService } from '@/characters/characters.service';
import type { CharacterImportTextOptions } from '@/characters/importCharacterText';
import type { CharacterSummary } from '@/models/Character';

interface PendingImport {
  contents: string;
  installed: CharacterSummary;
}

/** The characters stored on this device. Import asks replace or keep-both by
 *  uuid, never by name; export writes one file per character. */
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
  readonly warnings = signal<string[]>([]);
  readonly notice = signal<string | null>(null);
  readonly busy = signal(false);
  readonly pendingImport = signal<PendingImport | null>(null);
  readonly confirmingRemoval = signal<CharacterSummary | null>(null);

  constructor() {
    void this.load();
  }

  async importPicked(): Promise<void> {
    this.warnings.set([]);
    await this.busyDuring(async () => {
      const result = await this.charactersService.importPicked();
      if (result === null) {
        return;
      }
      await this.handleImport(result);
    });
  }

  async replaceInstalled(): Promise<void> {
    const pending = this.pendingImport();
    if (pending === null) {
      return;
    }
    await this.finishImport(pending.contents, { mode: 'replace' });
  }

  async keepBoth(): Promise<void> {
    const pending = this.pendingImport();
    if (pending === null) {
      return;
    }
    await this.finishImport(pending.contents, { mode: 'keep-both' });
  }

  cancelImport(): void {
    this.pendingImport.set(null);
  }

  async exportCharacter(character: CharacterSummary): Promise<void> {
    await this.busyDuring(async () => {
      if (await this.charactersService.export(character.uuid, character.name)) {
        this.notice.set(`Exported "${character.name}".`);
      }
    });
  }

  askToRemove(character: CharacterSummary): void {
    this.confirmingRemoval.set(character);
  }

  cancelRemoval(): void {
    this.confirmingRemoval.set(null);
  }

  async remove(character: CharacterSummary): Promise<void> {
    await this.busyDuring(async () => {
      await this.charactersService.remove(character.uuid);
      this.confirmingRemoval.set(null);
      this.notice.set(`Removed "${character.name}".`);
      await this.load();
    });
  }

  private async finishImport(
    contents: string,
    options: CharacterImportTextOptions,
  ): Promise<void> {
    this.warnings.set([]);
    await this.busyDuring(async () => {
      await this.handleImport(await this.charactersService.import(contents, options));
    });
  }

  private async handleImport(result: CharacterImportResult): Promise<void> {
    if (result.status === 'invalid') {
      this.problems.set(result.problems);
      return;
    }
    if (result.status === 'blocked') {
      this.problems.set(result.blockers);
      return;
    }
    this.warnings.set(result.outcome.warnings);
    if (result.outcome.status === 'needs-mode') {
      this.pendingImport.set({
        contents: result.outcome.contents,
        installed: result.outcome.installed,
      });
      return;
    }
    this.pendingImport.set(null);
    this.notice.set(`Imported "${result.outcome.character.name}".`);
    await this.load();
  }

  private async load(): Promise<void> {
    try {
      this.characters.set(await this.charactersService.list());
    } catch (error) {
      this.problems.set([errorMessage(error)]);
    }
  }

  private async busyDuring(work: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.problems.set([]);
    this.notice.set(null);
    try {
      await work();
    } catch (error) {
      this.problems.set([errorMessage(error)]);
    } finally {
      this.busy.set(false);
    }
  }
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return 'the character operation failed';
}
