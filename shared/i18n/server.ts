import { EN, type Catalog } from './en';
import { ES } from './es';
import { translate, type Locale, type MessageRef } from './messages';

/** Catalogues for callers that are not the renderer: the Electron main process
 *  and the Capacitor worker. Keeping this import out of `messages.ts` keeps the
 *  Spanish catalogue out of the renderer's initial chunk, where `LocaleService`
 *  loads it on demand. */
const CATALOGS: Record<Locale, Catalog> = { en: EN, es: ES };

export function serverTranslator(
  locale: Locale = 'en',
): (message: MessageRef) => string {
  const catalog = CATALOGS[locale];
  return (message) => translate(catalog, message);
}
