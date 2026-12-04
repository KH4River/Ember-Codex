import { Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressBarModule } from '@angular/material/progress-bar';

import type { PackImportResult } from '@/api/DatabaseApi';
import type { PackSummary } from '@/models/PackSummary';
import type { ImportCount, ImportProgress, ImportResult } from '@/packs/importPack';
import type { ImportTextOptions } from '@/packs/importPackText';
import type { TranslationReport } from '@/packs/translation';
import { PacksService } from '@/packs/packs.service';
import { LocaleService } from '@/locale/locale.service';

export interface PendingImport {
  contents: string;
  installed: PackSummary;
}

/** What the last import attempt did, including a refusal. The page renders
 *  this; it never recomputes it from the pack list. */
export interface ImportReport {
  /** Null when validation refused the file before its source was read. */
  name: string | null;
  status: 'imported' | 'refused';
  counts: ImportCount[];
  added: number;
  updated: number;
  rowsWritten: number;
  elapsedMs: number;
  warnings: string[];
  reasons: string[];
}

/** The pack screen. Every flow is one call into PacksService plus one signal;
 *  the page never parses, validates or names a file. */
@Component({
  selector: 'app-packs-page',
  imports: [MatButtonModule, MatProgressBarModule],
  templateUrl: './packs-page.html',
  styleUrl: './packs-page.scss',
})
export class PacksPage {
  private readonly packsService = inject(PacksService);
  protected readonly locale = inject(LocaleService);

  readonly packs = signal<PackSummary[]>([]);
  readonly problems = signal<string[]>([]);
  readonly notice = signal<string | null>(null);
  readonly busy = signal(false);
  readonly pendingImport = signal<PendingImport | null>(null);
  readonly confirmingRemoval = signal<PackSummary | null>(null);
  readonly newKey = signal('');
  readonly lastImport = signal<ImportReport | null>(null);
  readonly importProgress = signal<ImportProgress | null>(null);

  constructor() {
    void this.load();
  }

  async importPicked(): Promise<void> {
    await this.busyDuring(async () => {
      this.lastImport.set(null);
      const result = await this.packsService.importPicked({}, (progress) =>
        this.importProgress.set(progress),
      );
      if (result === null) {
        return;
      }
      await this.handleImport(result);
    });
  }

  /** A translation file changes the text of an installed pack's rows, so it goes
   *  through the same file seam and the same busy/error handling. */
  async importTranslation(): Promise<void> {
    await this.busyDuring(async () => {
      const result = await this.packsService.importTranslation();
      if (result === null) {
        return;
      }
      if (result.status === 'invalid') {
        this.problems.set(result.problems);
        return;
      }
      this.notice.set(this.translationNotice(result.report));
      await this.load();
    });
  }

  private translationNotice(report: TranslationReport): string {
    const done = this.locale.t({
      key: 'packs.translationDone',
      values: { count: report.translated, source: report.source },
    });
    if (report.missing.length === 0) return done;
    const missing = this.locale.t({
      key: 'packs.translationMissing',
      values: { count: report.missing.length },
    });
    return `${done} ${missing}`;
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
    const newSlug = this.newKey().trim();
    if (newSlug === '') {
      this.problems.set([this.locale.t({ key: 'packs.enterNewKey' })]);
      return;
    }
    await this.finishImport(pending.contents, { mode: 'keep-both', newSlug });
  }

  cancelImport(): void {
    this.pendingImport.set(null);
    this.newKey.set('');
  }

  async exportPack(slug: string): Promise<void> {
    await this.busyDuring(async () => {
      if (await this.packsService.export(slug)) {
        this.notice.set(this.locale.t({ key: 'packs.exported', values: { slug } }));
      }
    });
  }

  askToRemove(pack: PackSummary): void {
    this.confirmingRemoval.set(pack);
  }

  cancelRemoval(): void {
    this.confirmingRemoval.set(null);
  }

  async remove(pack: PackSummary): Promise<void> {
    await this.busyDuring(async () => {
      const outcome = await this.packsService.remove(pack.slug);
      if (!outcome.removed) {
        this.problems.set(outcome.blockers);
        return;
      }
      this.confirmingRemoval.set(null);
      this.notice.set(this.locale.t({ key: 'packs.removed', values: { slug: pack.slug } }));
      await this.load();
    });
  }

  /** A count row names a table, so it travels as the same identifier the
   *  importer uses and the catalogue names it. An unknown table keeps its key
   *  rather than disappearing from the report. */
  tableLabel(table: string): string {
    return this.locale.tStored(`pack.table.${table}`, null) ?? table;
  }

  private async finishImport(contents: string, options: ImportTextOptions): Promise<void> {
    await this.busyDuring(async () => {
      this.lastImport.set(null);
      const result = await this.packsService.import(contents, options, (progress) =>
        this.importProgress.set(progress),
      );
      await this.handleImport(result);
    });
  }

  private async handleImport(result: PackImportResult): Promise<void> {
    if (result.status === 'invalid') {
      this.lastImport.set(refusal(result.problems));
      return;
    }
    if (result.status === 'blocked') {
      this.lastImport.set(refusal(result.blockers));
      return;
    }
    if (result.outcome.status === 'needs-mode') {
      this.pendingImport.set({
        contents: result.outcome.contents,
        installed: result.outcome.installed,
      });
      return;
    }
    this.lastImport.set(
      report(result.outcome.file.source.name, result.outcome.result),
    );
    await this.imported();
  }

  private async imported(): Promise<void> {
    this.pendingImport.set(null);
    this.newKey.set('');
    await this.load();
  }

  private async load(): Promise<void> {
    try {
      this.packs.set(await this.packsService.list());
    } catch (error) {
      this.problems.set(problemsOf(error, this.locale.t({ key: 'error.packOperation' })));
    }
  }

  private async busyDuring(work: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.problems.set([]);
    this.notice.set(null);
    this.importProgress.set(null);
    try {
      await work();
    } catch (error) {
      this.problems.set(problemsOf(error, this.locale.t({ key: 'error.packOperation' })));
    } finally {
      this.busy.set(false);
    }
  }
}

/** The file seam and the transport still throw plain errors; the importer's
 *  two refusals arrive as data instead. */
function problemsOf(error: unknown, fallback: string): string[] {
  if (error instanceof Error) {
    return [error.message];
  }
  return [fallback];
}

function report(name: string, result: ImportResult): ImportReport {
  return {
    name,
    status: 'imported',
    counts: result.counts,
    added: sum(result.counts, 'inserted'),
    updated: sum(result.counts, 'updated'),
    rowsWritten: result.rowsWritten,
    elapsedMs: result.elapsedMs,
    warnings: result.warnings,
    reasons: [],
  };
}

function refusal(reasons: string[]): ImportReport {
  return {
    name: null,
    status: 'refused',
    counts: [],
    added: 0,
    updated: 0,
    rowsWritten: 0,
    elapsedMs: 0,
    warnings: [],
    reasons,
  };
}

function sum(counts: readonly ImportCount[], key: 'inserted' | 'updated'): number {
  let total = 0;
  for (const count of counts) total += count[key];
  return total;
}
