import { NativeModules, PermissionsAndroid, Platform } from 'react-native';

import type { Locale } from '../../../shared/i18n/messages';
import { serverTranslator } from '../../../shared/i18n/server';
import {
  createImportNotification,
  type ImportNotification,
  type NotificationShade,
} from '../../../shared/packs/importNotification';

const native: NotificationShade = NativeModules.ImportProgress;

const shade: NotificationShade = {
  start(frame) {
    askToNotify();
    return native.start(frame);
  },
  update: (frame) => native.update(frame),
  finish: (frame) => native.finish(frame),
};

/** Android 13 and later hide the notification without this. A refusal still
 *  leaves the service holding the process. */
function askToNotify(): void {
  if (Number(Platform.Version) < 33) return;
  PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS).catch(
    () => undefined
  );
}

/** One job's notification, worded in its language. The language is read each
 *  time a line is written, so a job can learn it after it has begun. */
export function importNotification(locale: () => Locale): ImportNotification {
  return createImportNotification(shade, (message) => serverTranslator(locale())(message));
}
