import { createContext, useContext } from 'react';

import type { RenderText } from '../../../shared/characters/sheetText';
import { EN } from '../../../shared/i18n/en';
import { ES } from '../../../shared/i18n/es';
import {
  renderDisplay,
  storedMessage,
  type Locale,
  type MessageRef,
} from '../../../shared/i18n/messages';
import { serverTranslator } from '../../../shared/i18n/server';
import type { Translate } from '../../../shared/packs/diagnostics';
import type { StoredText } from '../../../shared/characters/sheetLog';
import { THEMES, type Palette } from '../theme/themes.generated';

const CATALOGS = { en: EN, es: ES };

export interface Appearance {
  palette: Palette;
  locale: Locale;
  t: (key: keyof typeof EN, values?: MessageRef['values']) => string;
  /** What the shared sheet functions take to write their words. */
  translate: Translate;
  render: RenderText;
  /** The words behind a key a roll-log row stored. */
  stored: StoredText;
}

export function appearance(palette: Palette, locale: Locale): Appearance {
  const translate = serverTranslator(locale);
  return {
    locale,
    palette,
    t: (key, values) => translate({ key, values }),
    translate,
    render: (value) => renderDisplay(CATALOGS[locale], value),
    stored: (key, values) => storedMessage(CATALOGS[locale], key, values),
  };
}

export const AppearanceContext = createContext<Appearance>(appearance(THEMES.ember.dark, 'en'));

export function useAppearance(): Appearance {
  return useContext(AppearanceContext);
}
