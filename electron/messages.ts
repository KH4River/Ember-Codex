import { app } from 'electron';

import { isLocale, type Locale } from '../shared/i18n/messages';
import { serverTranslator } from '../shared/i18n/server';

/**
 * Text the main process paints or asks for before the renderer exists — the
 * splash, the boot-failure dialog, the file dialog's filter — cannot know the
 * language the player chose inside the app, because that choice lives in the
 * renderer. The OS locale is the only source available this early.
 */
export function mainTranslate(): ReturnType<typeof serverTranslator> {
  const base = app.getLocale().split('-')[0];
  const locale: Locale = isLocale(base) ? base : 'en';
  return serverTranslator(locale);
}
