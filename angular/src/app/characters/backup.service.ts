import { Injectable, inject } from '@angular/core';

import type { BundleRestoreReport } from '@/api/backupBundle';
import { LanguageService } from '@/locale/language.service';
import { LocaleService } from '@/locale/locale.service';
import { DatabaseService } from '@/shell/database.service';
import { JsonFilesService } from '@/shell/json-files.service';
import { ThemePreferenceService } from '@/theme/theme-preference.service';

export type BackupRestoreOutcome =
  | { status: 'restored'; report: BundleRestoreReport }
  | { status: 'cancelled' }
  | { status: 'invalid'; problems: string[] };

/** The page asks this service for one decision and one file. The database
 *  builds and reads the bundle; the file seam picks the path. */
@Injectable({ providedIn: 'root' })
export class BackupService {
  private readonly database = inject(DatabaseService);
  private readonly files = inject(JsonFilesService);
  private readonly locale = inject(LocaleService);
  private readonly language = inject(LanguageService);
  private readonly theme = inject(ThemePreferenceService);

  /** False means the user dismissed the save picker. */
  async exportAll(): Promise<boolean> {
    const contents = await this.database.exportBundle();
    return this.files.saveJson(contents, 'ember-codex-backup.json');
  }

  async restore(): Promise<BackupRestoreOutcome> {
    const opened = await this.files.openJson();
    if (opened === null) {
      return { status: 'cancelled' };
    }
    const result = await this.database.restoreBundle(opened.contents, this.locale.locale());
    if (result.status === 'invalid') {
      return { status: 'invalid', problems: result.problems };
    }
    // The file carried a language and a theme; the window adopts both now
    // instead of on the next launch.
    await this.language.adopt();
    await this.theme.adopt();
    return { status: 'restored', report: result.report };
  }
}
