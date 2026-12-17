import type { DatabaseApi } from '../../../shared/api/DatabaseApi';
import type { BundleRestoreResult } from '../../../shared/api/backupBundle';
import type { Locale } from '../../../shared/i18n/messages';
import type { ImportNotification } from '../../../shared/packs/importNotification';
import type { ImportProgressHandler } from '../../../shared/packs/importPack';

interface Database {
  api: DatabaseApi;
  boot(onProgress?: ImportProgressHandler): Promise<void>;
}

/** The long jobs report themselves to the notification shade. */
export function notifyDatabase(
  { api, boot }: Database,
  bootLocale: Locale,
  notificationFor: (locale: Locale) => ImportNotification
): Database {
  const notifying: DatabaseApi = {
    ...api,
    importPack(contents, options, onProgress) {
      return notificationFor(options?.locale ?? bootLocale).during(
        (report) => api.importPack(contents, options, both(report, onProgress)),
        (result) => result.status === 'ok'
      );
    },
    restoreBundle(contents, locale, onProgress) {
      return notificationFor(locale ?? bootLocale).during(
        (report) => api.restoreBundle(contents, locale, both(report, onProgress)),
        restoredWhole
      );
    },
  };
  return {
    api: notifying,
    boot(onProgress) {
      return notificationFor(bootLocale).during(
        (report) => boot(both(report, onProgress)),
        () => true
      );
    },
  };
}

function both(
  report: ImportProgressHandler,
  onProgress?: ImportProgressHandler
): ImportProgressHandler {
  return (progress) => {
    report(progress);
    onProgress?.(progress);
  };
}

function restoredWhole(result: BundleRestoreResult): boolean {
  if (result.status !== 'ok') return false;
  return result.report.packs.refused.length + result.report.characters.refused.length === 0;
}
