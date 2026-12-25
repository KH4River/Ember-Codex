import type { DatabaseApi } from '../../../shared/api/DatabaseApi';
import type { Locale } from '../../../shared/i18n/messages';
import {
  importSucceeded,
  restoreSucceeded,
  type ImportNotification,
} from '../../../shared/packs/importNotification';
import type { ImportProgressHandler } from '../../../shared/packs/importPack';

interface Database {
  api: DatabaseApi;
  boot(onProgress?: ImportProgressHandler, onLocale?: (locale: Locale) => void): Promise<void>;
}

/** The long jobs report themselves to the notification shade, in the language
 *  the app uses: the device's until the boot has read the stored one. */
export function notifyDatabase(
  { api, boot }: Database,
  bootLocale: Locale,
  notificationFor: (locale: () => Locale) => ImportNotification
): Database {
  let appLocale = bootLocale;
  const notifying: DatabaseApi = {
    ...api,
    importPack(contents, options, onProgress) {
      return notificationFor(() => options?.locale ?? appLocale).during(
        (report) => api.importPack(contents, options, both(report, onProgress)),
        importSucceeded
      );
    },
    restoreBundle(contents, locale, onProgress) {
      return notificationFor(() => locale ?? appLocale).during(
        (report) => api.restoreBundle(contents, locale, both(report, onProgress)),
        restoreSucceeded
      );
    },
  };
  return {
    api: notifying,
    boot(onProgress) {
      return notificationFor(() => appLocale).during(
        (report) =>
          boot(both(report, onProgress), (locale) => {
            appLocale = locale;
          }),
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
