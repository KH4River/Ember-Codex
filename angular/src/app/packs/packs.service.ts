import { Injectable, inject } from '@angular/core';

import type { PackImportResult } from '@/api/DatabaseApi';
import type { PackSummary } from '@/models/PackSummary';
import type { ImportProgressHandler } from '@/packs/importPack';
import type { ImportTextOptions } from '@/packs/importPackText';
import type { PackRemoval } from '@/packs/removePack';
import type { TranslationResult } from '@/packs/translation';

import { DatabaseService } from '@/shell/database.service';
import { JsonFilesService } from '@/shell/json-files.service';
import { LocaleService } from '@/locale/locale.service';

/** The pack feature's entry point: the page and any future extractor call this
 *  and nothing below it. */
@Injectable({ providedIn: 'root' })
export class PacksService {
  private readonly database = inject(DatabaseService);
  private readonly files = inject(JsonFilesService);
  private readonly locale = inject(LocaleService);

  list(): Promise<PackSummary[]> {
    return this.database.listPacks();
  }

  import(
    contents: string,
    options: ImportTextOptions = {},
    onProgress?: ImportProgressHandler,
  ): Promise<PackImportResult> {
    const localized: ImportTextOptions = { ...options, locale: this.locale.locale() };
    if (onProgress === undefined) {
      return this.database.importPack(contents, localized);
    }
    return this.database.importPack(contents, localized, onProgress);
  }

  /** Null means the user cancelled the picker. */
  async importPicked(
    options: ImportTextOptions = {},
    onProgress?: ImportProgressHandler,
  ): Promise<PackImportResult | null> {
    const opened = await this.files.openJson();
    if (opened === null) {
      return null;
    }
    return this.import(opened.contents, options, onProgress);
  }

  async export(slug: string): Promise<boolean> {
    const contents = await this.database.exportPack(slug, this.locale.locale());
    return this.files.saveJson(contents, safeFileName(slug));
  }

  /** Null means the user cancelled the picker. */
  async importTranslation(): Promise<TranslationResult | null> {
    const opened = await this.files.openJson();
    if (opened === null) {
      return null;
    }
    return this.database.importTranslation(opened.contents, this.locale.locale());
  }

  remove(slug: string): Promise<PackRemoval> {
    return this.database.removePack(slug, this.locale.locale());
  }
}

/** The slug is a key, not a path: anything it cannot hold becomes `_`. */
export function safeFileName(slug: string): string {
  return `${slug.replace(/[^A-Za-z0-9._-]/g, '_')}.json`;
}
