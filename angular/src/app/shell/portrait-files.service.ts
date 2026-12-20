import { Injectable, inject } from '@angular/core';

import { LocaleService } from '@/locale/locale.service';

/** The renderer's picture seam: the desktop picker, or a refusal where there is
 *  none. */
@Injectable({ providedIn: 'root' })
export class PortraitFilesService {
  private readonly locale = inject(LocaleService);

  /** The chosen picture as a data URL; null when the player backs out. */
  async pickPortrait(): Promise<string | null> {
    const desktop = window.electronAPI?.portraitFiles;
    if (desktop === undefined) {
      throw new Error(this.locale.t({ key: 'error.filesUnavailable' }));
    }
    return desktop.pickPortrait(this.locale.locale());
  }
}
