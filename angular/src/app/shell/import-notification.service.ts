import { Injectable, inject } from '@angular/core';
import { Capacitor, registerPlugin } from '@capacitor/core';

import { LocaleService } from '@/locale/locale.service';
import { createImportNotification, type NotificationShade } from '@/packs/importNotification';
import type { ImportProgressHandler } from '@/packs/importPack';

interface ImportProgressPlugin {
  start(options: { title: string; text: string; percent: number }): Promise<void>;
  update(options: { text: string; percent: number }): Promise<void>;
  finish(options: { text: string }): Promise<void>;
}

const plugin = registerPlugin<ImportProgressPlugin>('ImportProgress');

const shade: NotificationShade = {
  start: (frame) => onDevice(() => plugin.start(frame)),
  update: (frame) => onDevice(() => plugin.update(frame)),
  finish: (frame) => onDevice(() => plugin.finish(frame)),
};

/** The browser and Electron have nowhere to put a notification. */
function onDevice(work: () => Promise<void>): Promise<void> {
  if (!Capacitor.isNativePlatform()) return Promise.resolve();
  return work();
}

/**
 * The Android notification that holds the process while content imports and
 * reports where it is. The import itself runs in the worker; this only tells
 * the shell what to show.
 */
@Injectable({ providedIn: 'root' })
export class ImportNotificationService {
  private readonly locale = inject(LocaleService);
  private readonly notification = createImportNotification(shade, (message) =>
    this.locale.t(message),
  );

  report(phase: string, percent: number): void {
    this.notification.report(phase, percent);
  }

  finish(failed = false): void {
    this.notification.finish(failed);
  }

  during<T>(
    job: (onProgress: ImportProgressHandler) => Promise<T>,
    succeeded: (result: T) => boolean,
  ): Promise<T> {
    return this.notification.during(job, succeeded);
  }
}
