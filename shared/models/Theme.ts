/** The page brightness. `system` follows the operating system; the resolved
 *  brightness is what reaches the CSS. */
export type Scheme = 'dark' | 'light' | 'system';

/** The accent palette, separate from the brightness. Ember is the shipped
 *  default; a new accent joins this union, the theme CSS, the splash list in
 *  angular/src/index.html, the catalogue's label and the settings page. */
export type Accent =
  | 'ember'
  | 'rose'
  | 'pastel-rose'
  | 'arcane'
  | 'pastel-arcane'
  | 'grove'
  | 'pastel-grove'
  | 'storm'
  | 'pastel-storm'
  | 'dawn'
  | 'pastel-dawn'
  | 'tome'
  | 'pastel-tome'
  | 'blood-moon'
  | 'basic'
  | 'high-contrast';

export const DEFAULT_SCHEME: Scheme = 'dark';
export const DEFAULT_ACCENT: Accent = 'ember';

const SCHEMES: readonly Scheme[] = ['dark', 'light', 'system'];
const ACCENTS: readonly Accent[] = [
  'ember',
  'rose',
  'pastel-rose',
  'arcane',
  'pastel-arcane',
  'grove',
  'pastel-grove',
  'storm',
  'pastel-storm',
  'dawn',
  'pastel-dawn',
  'tome',
  'pastel-tome',
  'blood-moon',
  'basic',
  'high-contrast',
];

export function isScheme(value: unknown): value is Scheme {
  return typeof value === 'string' && (SCHEMES as readonly string[]).includes(value);
}

export function isAccent(value: unknown): value is Accent {
  return typeof value === 'string' && (ACCENTS as readonly string[]).includes(value);
}
