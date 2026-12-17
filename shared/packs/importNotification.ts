import type { BundleRestoreResult } from '../api/backupBundle';
import type { Translate } from './diagnostics';
import type { PackImportResult } from '../api/DatabaseApi';
import type { ImportProgressHandler } from './importPack';

/** The system notification, as each shell provides it. */
export interface NotificationShade {
  start(frame: { title: string; text: string; percent: number }): Promise<unknown>;
  update(frame: { text: string; percent: number }): Promise<unknown>;
  finish(frame: { text: string }): Promise<unknown>;
}

/** Whether the notification may claim the content is there. */
export function importSucceeded(result: PackImportResult): boolean {
  return result.status === 'ok';
}

/** A restore that left anything out is not claimed as done. */
export function restoreSucceeded(result: BundleRestoreResult): boolean {
  if (result.status !== 'ok') return false;
  return result.report.packs.refused.length + result.report.characters.refused.length === 0;
}

export type ImportNotification = ReturnType<typeof createImportNotification>;

/** Frames arrive once per batch; the shade does not need every one. */
const UPDATE_INTERVAL = 500;

/**
 * What the notification says while content imports. It only reports: a
 * notification that fails is never allowed to fail the import.
 */
export function createImportNotification(shade: NotificationShade, t: Translate) {
  let started = false;
  let lastAt = 0;
  let lastText = '';
  let lastPercent = -1;

  function remember(phase: string, percent: number): void {
    lastText = phase;
    lastPercent = percent;
    lastAt = Date.now();
  }

  /** A new phase always shows; a row count inside one phase is throttled. */
  function due(phase: string, percent: number): boolean {
    if (phase !== lastText) return true;
    return percent !== lastPercent && Date.now() - lastAt >= UPDATE_INTERVAL;
  }

  function send(work: () => Promise<unknown>): void {
    void work().catch(() => undefined);
  }

  function report(phase: string, percent: number): void {
    if (!started) {
      started = true;
      remember(phase, percent);
      send(() => shade.start({ title: t({ key: 'import.notify.title' }), text: phase, percent }));
      return;
    }
    if (!due(phase, percent)) return;
    remember(phase, percent);
    send(() => shade.update({ text: phase, percent }));
  }

  /** Leaves the finished notification up. A failure says so rather than
   *  claiming content that is not there. */
  function finish(failed = false): void {
    if (!started) return;
    started = false;
    let key: 'import.notify.done' | 'import.notify.failed' = 'import.notify.done';
    if (failed) key = 'import.notify.failed';
    send(() => shade.finish({ text: t({ key }) }));
  }

  /** Reports one job from its first frame to its outcome. */
  async function during<T>(
    job: (onProgress: ImportProgressHandler) => Promise<T>,
    succeeded: (result: T) => boolean,
  ): Promise<T> {
    try {
      const result = await job((progress) => report(progress.phase, progress.percent));
      finish(!succeeded(result));
      return result;
    } catch (error) {
      finish(true);
      throw error;
    }
  }

  return { report, finish, during };
}
