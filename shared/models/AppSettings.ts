import type { Locale } from '../i18n/messages';
import type { RollPreferences } from './Advantage';
import type { Accent, Scheme } from './Theme';

/** The settings a database keeps outside the renderer, so a backup carries
 *  them and another device can adopt them. The UI language, the brightness and
 *  the accent are what the app stores; the content edition is `source.locale`,
 *  because it belongs to the installed pack rather than to the interface. */
export interface AppSettings {
  uiLocale: Locale;
  uiScheme: Scheme;
  uiAccent: Accent;
  /** The advantage habit per kind of roll. A missing kind is `never`. */
  rollPreferences?: RollPreferences;
}
