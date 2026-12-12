import { createContext, useContext } from 'react';

import { EN } from '../../../shared/i18n/en';
import { serverTranslator } from '../../../shared/i18n/server';
import type { Locale, MessageRef } from '../../../shared/i18n/messages';
import { THEMES, type Palette } from '../theme/themes.generated';

export interface Appearance {
  palette: Palette;
  t: (key: keyof typeof EN, values?: MessageRef['values']) => string;
}

export function appearance(palette: Palette, locale: Locale): Appearance {
  const translate = serverTranslator(locale);
  return { palette, t: (key, values) => translate({ key, values }) };
}

export const AppearanceContext = createContext<Appearance>(appearance(THEMES.ember.dark, 'en'));

export function useAppearance(): Appearance {
  return useContext(AppearanceContext);
}
