import type { DatabaseApi } from '../api/DatabaseApi';
import type { Locale } from './messages';

type LanguageApi = Pick<DatabaseApi, 'setUiLocale' | 'applyContentLanguage'>;

/** Records the chosen language, then turns the bundled content to it. The first
 *  switch to a language imports its pack; later ones are a row read. */
export async function switchLanguage(api: LanguageApi, locale: Locale): Promise<void> {
  await api.setUiLocale(locale);
  await api.applyContentLanguage(locale);
}
