import { isLocale, type Locale } from './messages';

/** First run: the device's ordered language list decides, and a tag this build
 *  does not carry (`fr-FR`) is skipped rather than ending the search. */
export function preferredLocale(tags: readonly string[]): Locale {
  for (const tag of tags) {
    const base = tag.split('-')[0].toLowerCase();
    if (isLocale(base)) return base;
  }
  return 'en';
}
