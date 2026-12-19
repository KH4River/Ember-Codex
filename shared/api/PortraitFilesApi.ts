import type { Locale } from '../i18n/messages';

/** The picture seam. Desktop answers it from the main process, the phone from
 *  the system picker. The answer is what goes in `image.src`: a URL or a small
 *  data URL, never a path the renderer has to open. Null when the player backs
 *  out. `locale` only picks the language of a refusal. */
export interface PortraitFilesApi {
  pickPortrait(locale?: Locale): Promise<string | null>;
}
