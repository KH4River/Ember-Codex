import { Injectable, inject } from '@angular/core';
import { Capacitor, registerPlugin } from '@capacitor/core';

import { LocaleService } from '@/locale/locale.service';

interface ImportProgressPlugin {
  start(options: { title: string; text: string; percent: number }): Promise<void>;
  update(options: { text: string; percent: number }): Promise<void>;
  finish(options: { text: string }): Promise<void>;
}

const plugin = registerPlugin<ImportProgressPlugin>('ImportProgress');

/** Frames arrive once per batch; the shade does not need every one. */
const UPDATE_INTERVAL = 500;

/**
 * The Android notification that holds the process while content imports and
 * reports where it is. The import itself runs in the worker; this only tells
 * the shell what to show, and a notification that fails is never allowed to
 * fail the import. The browser and Electron have nowhere to put it.
 */
@Injectable({ providedIn: 'root' })
export class ImportNotificationService {
  private readonly locale = inject(LocaleService);
  private started = false;
  private lastAt = 0;
  private lastText = '';
  private lastPercent = -1;

  report(phase: string, percent: number): void {
    if (!this.started) {
      this.started = true;
      this.remember(phase, percent);
      this.send(() =>
        plugin.start({ title: this.locale.t({ key: 'import.notify.title' }), text: phase, percent }),
      );
      return;
    }
    if (!this.due(phase, percent)) return;
    this.remember(phase, percent);
    this.send(() => plugin.update({ text: phase, percent }));
  }

  /** Leaves the finished notification up; the service stops itself. A failure
   *  says so rather than claiming content that is not there. */
  finish(failed = false): void {
    if (!this.started) return;
    this.started = false;
    const key = failed ? 'import.notify.failed' : 'import.notify.done';
    this.send(() => plugin.finish({ text: this.locale.t({ key }) }));
  }

  private remember(phase: string, percent: number): void {
    this.lastText = phase;
    this.lastPercent = percent;
    this.lastAt = Date.now();
  }

  /** A new phase always shows; a row count inside one phase is throttled. */
  private due(phase: string, percent: number): boolean {
    if (phase !== this.lastText) return true;
    return percent !== this.lastPercent && Date.now() - this.lastAt >= UPDATE_INTERVAL;
  }

  private send(work: () => Promise<void>): void {
    if (!Capacitor.isNativePlatform()) return;
    void work().catch(() => undefined);
  }
}
