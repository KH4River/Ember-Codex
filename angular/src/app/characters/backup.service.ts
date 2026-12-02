import { Injectable, inject } from '@angular/core';

import type { BundleRestoreReport } from '@/api/backupBundle';
import { DatabaseService } from '@/shell/database.service';
import { JsonFilesService } from '@/shell/json-files.service';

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
    const result = await this.database.restoreBundle(opened.contents);
    if (result.status === 'invalid') {
      return { status: 'invalid', problems: result.problems };
    }
    return { status: 'restored', report: result.report };
  }
}
