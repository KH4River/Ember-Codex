import { nativeImage } from 'electron';

import type { Locale } from '../shared/i18n/messages';
import { serverTranslator } from '../shared/i18n/server';

const SIDE = 256;

/** The picture's centre as a small square JPEG data URL, so the character
 *  carries it in the database, a backup or an export without a path to a file
 *  that may move. */
export function portraitDataUrl(path: string, locale: Locale = 'en'): string {
  const image = nativeImage.createFromPath(path);
  if (image.isEmpty()) {
    throw new Error(serverTranslator(locale)({ key: 'portrait.unreadable' }));
  }
  const { width, height } = image.getSize();
  const side = Math.min(width, height);
  const square = image.crop({
    x: Math.floor((width - side) / 2),
    y: Math.floor((height - side) / 2),
    width: side,
    height: side,
  });
  const small = square.resize({ width: SIDE, height: SIDE, quality: 'good' });
  return `data:image/jpeg;base64,${small.toJPEG(85).toString('base64')}`;
}
