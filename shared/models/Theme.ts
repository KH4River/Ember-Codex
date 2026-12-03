/** The page brightness. Both modes derive from the same Material system theme,
 *  so every accent works on either one. */
export type Scheme = 'dark' | 'light';

/** The accent palette, separate from the brightness. Ember is the shipped
 *  default; a new accent joins this union, the theme CSS, the splash list in
 *  angular/src/index.html, the catalogue's label and the settings page. */
export type Accent = 'ember' | 'rose' | 'arcane' | 'grove' | 'storm' | 'dawn' | 'tome';

export const DEFAULT_SCHEME: Scheme = 'dark';
export const DEFAULT_ACCENT: Accent = 'ember';

const SCHEMES: readonly Scheme[] = ['dark', 'light'];
const ACCENTS: readonly Accent[] = ['ember', 'rose', 'arcane', 'grove', 'storm', 'dawn', 'tome'];

export function isScheme(value: unknown): value is Scheme {
  return typeof value === 'string' && (SCHEMES as readonly string[]).includes(value);
}

export function isAccent(value: unknown): value is Accent {
  return typeof value === 'string' && (ACCENTS as readonly string[]).includes(value);
}
