import { Injectable, inject } from '@angular/core';

import type { Accent, Scheme } from '@/models/Theme';
import { DatabaseService } from '@/shell/database.service';

import { ThemeService } from './theme.service';

/**
 * The brightness and accent are saved in both places they need to be: renderer
 * storage is the device's fast path and paints the first frame, the database is
 * the copy a backup carries. ThemeService owns the document; this service only
 * makes the two stores agree.
 */
@Injectable({ providedIn: 'root' })
export class ThemePreferenceService {
  private readonly theme = inject(ThemeService);
  private readonly database = inject(DatabaseService);
  private started?: Promise<void>;

  /** Runs once, after boot: whatever this device is showing becomes the
   *  stored record. A failure is logged, not shown — the page is already in
   *  the right theme, and the next launch retries. */
  init(): Promise<void> {
    this.started ??= this.reconcile().catch((error) => {
      console.warn('theme: the stored choice could not be mirrored', error);
    });
    return this.started;
  }

  private async reconcile(): Promise<void> {
    await this.database.setUiScheme(this.theme.scheme());
    await this.database.setUiAccent(this.theme.accent());
  }

  async switchScheme(scheme: Scheme): Promise<void> {
    this.theme.setScheme(scheme);
    try {
      await this.database.setUiScheme(scheme);
    } catch (error) {
      // The switch already happened; the mirror must not undo it.
      console.warn('theme: the scheme could not be stored', error);
    }
  }

  async switchAccent(accent: Accent): Promise<void> {
    this.theme.setAccent(accent);
    try {
      await this.database.setUiAccent(accent);
    } catch (error) {
      // The switch already happened; the mirror must not undo it.
      console.warn('theme: the accent could not be stored', error);
    }
  }

  /** After a restore the bundle is the truth, so the running page follows the
   *  theme it carried instead of waiting for a reload. */
  async adopt(): Promise<void> {
    const settings = await this.database.getSettings();
    this.theme.setScheme(settings.uiScheme);
    this.theme.setAccent(settings.uiAccent);
  }
}
