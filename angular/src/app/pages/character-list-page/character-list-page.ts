import { Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';

import type { CharacterImportResult } from '@/api/DatabaseApi';
import type { BundleRestoreReport } from '@/api/backupBundle';
import { BackupService } from '@/characters/backup.service';
import { CharactersService } from '@/characters/characters.service';
import type { CharacterImportTextOptions } from '@/characters/importCharacterText';
import type { MessageRef } from '@/i18n/messages';
import type { CharacterSummary } from '@/models/Character';
import { LocaleService } from '@/locale/locale.service';

interface PendingImport {
  contents: string;
  installed: CharacterSummary;
}

type Translate = (message: MessageRef) => string;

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
  protected readonly locale = inject(LocaleService);
  /** The catalogue bound here, so the restore helpers take a `Translate`. */
  private readonly t: Translate = (message) => this.locale.t(message);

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
        this.notice.set(
          this.locale.t({ key: 'list.notice.exported', values: { name: character.name } }),
        );
      }
    });
  }

  /** One file for the whole device; the per-character Export button stays. */
  async exportBackup(): Promise<void> {
    await this.busyDuring(async () => {
      if (await this.backupService.exportAll()) {
        this.notice.set(this.locale.t({ key: 'list.notice.backup' }));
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
      this.warnings.set(refusalLines(outcome.report, this.t));
      this.notice.set(restoreSummary(outcome.report, this.t));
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
      this.notice.set(this.locale.t({ key: 'list.notice.removed', values: { name: character.name } }));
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
    this.notice.set(
      this.locale.t({
        key: 'list.notice.imported',
        values: { name: result.outcome.character.name },
      }),
    );
    await this.load();
  }

  private async load(): Promise<void> {
    try {
      this.characters.set(await this.charactersService.list());
    } catch (error) {
      this.problems.set([errorMessage(error, this.locale.t({ key: 'error.characterOperation' }))]);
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
      this.problems.set([errorMessage(error, this.locale.t({ key: 'error.characterOperation' }))]);
    } finally {
      this.busy.set(false);
    }
  }
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error) return error.message;
  return fallback;
}

/** A refusal names the item and the importer's own reason, so the player can
 *  install the missing pack or fix the file. */
function refusalLines(report: BundleRestoreReport, t: Translate): string[] {
  return [...report.packs.refused, ...report.characters.refused].map((refusal) =>
    t({
      key: 'list.restore.refused',
      values: { name: refusal.name, reason: refusal.reason },
    }),
  );
}

function restoreSummary(report: BundleRestoreReport, t: Translate): string {
  return t({
    key: 'list.restore.summary',
    values: {
      characters: countLabel(report.characters.added.length, 'character', t),
      packs: countLabel(report.packs.added.length, 'pack', t),
    },
  });
}

function countLabel(count: number, kind: 'character' | 'pack', t: Translate): string {
  if (count === 1) return t({ key: `list.count.${kind}.one` });
  return t({ key: `list.count.${kind}.many`, values: { count } });
}
