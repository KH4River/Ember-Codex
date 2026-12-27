import { Injectable, inject } from '@angular/core';

import type { JsonFilesApi, OpenedJson } from '@/api/JsonFilesApi';
import { LocaleService } from '@/locale/locale.service';

/** The renderer's file seam: the desktop dialogs, or a refusal where there are
 *  none. */
@Injectable({ providedIn: 'root' })
export class JsonFilesService implements JsonFilesApi {
  private readonly locale = inject(LocaleService);

  async openJson(): Promise<OpenedJson | null> {
    return this.files().openJson(this.locale.locale());
  }

  async saveJson(contents: string, suggestedName: string): Promise<boolean> {
    return this.files().saveJson(contents, suggestedName, this.locale.locale());
  }

  private files(): JsonFilesApi {
    const desktop = window.electronAPI?.jsonFiles;
    if (desktop === undefined) {
      throw new Error(this.locale.t({ key: 'error.filesUnavailable' }));
    }
    return desktop;
  }
}
