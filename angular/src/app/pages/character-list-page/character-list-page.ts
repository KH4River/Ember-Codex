import { Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';

import type { CharacterImportResult } from '@/api/DatabaseApi';
import type { BundleRestoreReport } from '@/api/backupBundle';
import { BackupService } from '@/characters/backup.service';
import { CharactersService } from '@/characters/characters.service';
import type { CharacterImportTextOptions } from '@/characters/importCharacterText';
import type { CharacterSummary } from '@/models/Character';

interface PendingImport {
  contents: string;
  installed: CharacterSummary;
}

/** The characters stored on this device. Import asks replace or keep-both by
 *  uuid, never by name; export writes one file per character and one bundle for
 *  the whole device. */
@Component({
  selector: 'app-character-list-page',
  imports: [MatButtonModule, RouterLink],
  templateUrl: './character-list-page.html',
  styleUrl: './character-list-page.scss',
})
export class CharacterListPage {
  private readonly charactersService = inject(CharactersService);
  private readonly backupService = inject(BackupService);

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

  /** One file for the whole device; the per-character Export button stays. */
  async exportBackup(): Promise<void> {
    await this.busyDuring(async () => {
      if (await this.backupService.exportAll()) {
        this.notice.set('Saved every character and installed pack to one backup file.');
      }
    });
  }

  async restoreBackup(): Promise<void> {
    await this.busyDuring(async () => {
      const outcome = await this.backupService.restore();
      if (outcome.status === 'cancelled') {
        return;
      }
      if (outcome.status === 'invalid') {
        this.problems.set(outcome.problems);
        return;
      }
      this.warnings.set(refusalLines(outcome.report));
      this.notice.set(restoreSummary(outcome.report));
      await this.load();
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
    this.warnings.set([]);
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

/** A refusal names the item and the importer's own reason, so the player can
 *  install the missing pack or fix the file. */
function refusalLines(report: BundleRestoreReport): string[] {
  const lines: string[] = [];
  for (const refusal of [...report.packs.refused, ...report.characters.refused]) {
    lines.push(`Refused "${refusal.name}": ${refusal.reason}`);
  }
  return lines;
}

function restoreSummary(report: BundleRestoreReport): string {
  const characters = countLabel(report.characters.added.length, 'character');
  const packs = countLabel(report.packs.added.length, 'pack');
  return `Restored ${characters} and ${packs}.`;
}

function countLabel(count: number, noun: string): string {
  if (count === 1) {
    return `1 ${noun}`;
  }
  return `${count} ${noun}s`;
}
