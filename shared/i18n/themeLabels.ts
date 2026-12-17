import type { Accent } from '../models/Theme';
import type { MessageKey } from './en';

export const ACCENT_LABELS: Record<Accent, MessageKey> = {
  ember: 'theme.ember',
  rose: 'theme.rose',
  'pastel-rose': 'theme.pastelRose',
  arcane: 'theme.arcane',
  'pastel-arcane': 'theme.pastelArcane',
  grove: 'theme.grove',
  'pastel-grove': 'theme.pastelGrove',
  storm: 'theme.storm',
  'pastel-storm': 'theme.pastelStorm',
  dawn: 'theme.dawn',
  'pastel-dawn': 'theme.pastelDawn',
  tome: 'theme.tome',
  'pastel-tome': 'theme.pastelTome',
  'blood-moon': 'theme.bloodMoon',
  basic: 'theme.basic',
  'high-contrast': 'theme.highContrast',
};

/** The colour that stands for each theme in a picker. */
export const ACCENT_COLOURS: Record<Accent, string> = {
  ember: '#c2502f',
  rose: '#ba005c',
  'pastel-rose': '#ffb7ce',
  arcane: '#7d00fa',
  'pastel-arcane': '#e4c1f9',
  grove: '#026e00',
  'pastel-grove': '#d0e8b5',
  storm: '#006a6a',
  'pastel-storm': '#c3e4f7',
  dawn: '#9f7300',
  'pastel-dawn': '#fff1b5',
  tome: '#735545',
  'pastel-tome': '#f5e6d3',
  'blood-moon': '#9b2f3c',
  basic: '#8a8a8a',
  'high-contrast': '#000000',
};
