import { Injectable, computed, inject, signal } from '@angular/core';

import { LocaleService } from '../locale/locale.service';
import { DatabaseService } from '../shell/database.service';

export type BootStatus = 'preparing' | 'ready' | 'failed';

/**
 * Owns the one wait the app cannot avoid: opening the database and seeding the
 * SRD on first launch. The root component paints the boot screen first, then
 * starts this, so no byte of content work runs before the user sees something.
 */
@Injectable({ providedIn: 'root' })
export class BootService {
  private readonly database = inject(DatabaseService);
  private readonly locale = inject(LocaleService);
  private readonly statusState = signal<BootStatus>('preparing');
  private readonly errorState = signal<string | null>(null);
  private readonly elapsedState = signal(0);
  private run?: Promise<void>;
  private startedAt = 0;

  readonly status = this.statusState.asReadonly();
  readonly error = this.errorState.asReadonly();
  readonly rowsWritten = computed(() => this.database.seedProgress().rowsWritten);
  readonly phase = computed(() => this.database.seedProgress().phase);
  readonly percent = computed(() => this.database.seedProgress().percent);
  readonly elapsedSeconds = this.elapsedState.asReadonly();

  start(): Promise<void> {
    this.run ??= this.prepare();
    return this.run;
  }

  /** A reload is the honest retry: the worker, its connection and any partially
   *  applied seed are discarded, and the next launch starts from a clean state. */
  retry(): void {
    window.location.reload();
  }

  private async prepare(): Promise<void> {
    this.startedAt = Date.now();
    this.statusState.set('preparing');
    this.errorState.set(null);
    try {
      await this.database.prepare(this.locale.locale());
      this.elapsedState.set(Math.round((Date.now() - this.startedAt) / 100) / 10);
      try {
        console.info(`SQLite ${await this.database.sqliteVersion()}`);
      } catch {
        // The seed already proved the database answers; the version is only a
        // diagnostic line.
      }
      console.info(`boot: ready in ${this.elapsedState()}s`);
      this.statusState.set('ready');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error('boot: failed', error);
      this.errorState.set(message);
      this.statusState.set('failed');
    }
  }
}
