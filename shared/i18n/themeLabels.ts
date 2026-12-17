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
