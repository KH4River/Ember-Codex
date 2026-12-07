import { Injectable, inject } from '@angular/core';

import type { Locale } from '@/i18n/messages';
import { DatabaseService } from '@/shell/database.service';

import { LocaleService } from './locale.service';

/**
 * The language the app speaks, saved in both places it needs to be: renderer
 * storage is the device's fast path and decides the first frame, the database
 * is the copy a backup carries. LocaleService still owns the catalogue; this
 * service only makes the two stores agree.
 */
@Injectable({ providedIn: 'root' })
export class LanguageService {
  private readonly ui = inject(LocaleService);
  private readonly database = inject(DatabaseService);
  private started?: Promise<void>;

  /** Runs once, after boot: whatever this device is showing becomes the stored
   *  record, and the bundled SRD follows the same choice. A failure is logged,
   *  not shown — the app is already in the right language, and the next launch
   *  retries. */
  init(): Promise<void> {
    this.started ??= this.reconcile().catch((error) => {
      console.warn('language: the stored choice could not be mirrored', error);
    });
    return this.started;
  }

  private async reconcile(): Promise<void> {
    await this.database.setUiLocale(this.ui.locale());
    await this.database.applyContentLanguage(this.ui.locale());
  }

  async switchTo(locale: Locale): Promise<void> {
    try {
      await this.ui.setLocale(locale);
      await this.database.setUiLocale(locale);
      // The bundled SRD follows the interface language; the first switch in a
      // session re-imports the pack, later ones are a row read.
      await this.database.applyContentLanguage(locale);
    } catch (error) {
      // A catalogue that will not load leaves the current language; a failed
      // mirror leaves the interface switched. Both are logged, not shown.
      console.warn('language: the choice could not be applied', error);
    }
  }

  /** After a restore the bundle is the truth, so the running window follows the
   *  language it carried instead of waiting for a reload. */
  async adopt(): Promise<void> {
    const settings = await this.database.getSettings();
    if (settings.uiLocale === this.ui.locale()) return;
    try {
      await this.ui.setLocale(settings.uiLocale);
    } catch (error) {
      // The restored language has no catalogue in this build; the next launch
      // retries from the stored choice.
      console.warn('language: the restored choice could not be loaded', error);
    }
  }
}
