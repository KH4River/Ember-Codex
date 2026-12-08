import { isLocale, type Locale } from '../../i18n/messages';
import {
  isAdvantagePreference,
  ROLL_KINDS,
  type AdvantagePreference,
  type RollKind,
  type RollPreferences,
} from '../../models/Advantage';
import type { AppSettings } from '../../models/AppSettings';
import {
  DEFAULT_ACCENT,
  DEFAULT_SCHEME,
  isAccent,
  isScheme,
  type Accent,
  type Scheme,
} from '../../models/Theme';
import type { DatabasePort } from '../DatabasePort';

/** The settings table is text-only. A row the reader cannot understand falls
 *  back to the default rather than breaking boot, and a key that was never
 *  written — the theme keys are stored only after the player picks one — reads
 *  as absent. */

const UI_LOCALE_KEY = 'ui_locale';
const UI_SCHEME_KEY = 'ui_scheme';
const UI_ACCENT_KEY = 'ui_accent';
/** The first theme build stored brightness under this key. */
const LEGACY_UI_THEME_KEY = 'ui_theme';
const ADVANTAGE_KEY_PREFIX = 'advantage.';

export async function readSettings(port: DatabasePort): Promise<AppSettings> {
  const locale = await readValue(port, UI_LOCALE_KEY);
  const scheme = await readScheme(port);
  const accent = await readValue(port, UI_ACCENT_KEY);
  return {
    uiLocale: isLocale(locale) ? locale : 'en',
    uiScheme: isScheme(scheme) ? scheme : DEFAULT_SCHEME,
    uiAccent: isAccent(accent) ? accent : DEFAULT_ACCENT,
    ...(await readRollSettings(port)),
  };
}

async function readRollSettings(port: DatabasePort): Promise<{ rollPreferences?: RollPreferences }> {
  const preferences: RollPreferences = {};
  for (const kind of ROLL_KINDS) {
    const stored = await readValue(port, `${ADVANTAGE_KEY_PREFIX}${kind}`);
    if (isAdvantagePreference(stored)) preferences[kind] = stored;
  }
  if (Object.keys(preferences).length === 0) return {};
  return { rollPreferences: preferences };
}

export async function writeRollPreference(
  port: DatabasePort,
  kind: RollKind,
  preference: AdvantagePreference,
): Promise<void> {
  await writeSetting(port, `${ADVANTAGE_KEY_PREFIX}${kind}`, preference);
}

async function readScheme(port: DatabasePort): Promise<string | undefined> {
  const stored = await readValue(port, UI_SCHEME_KEY);
  if (stored !== undefined) return stored;
  return readValue(port, LEGACY_UI_THEME_KEY);
}

async function readValue(port: DatabasePort, key: string): Promise<string | undefined> {
  const row = await port.get<{ value: string }>(
    'SELECT value FROM app_setting WHERE setting_key = ?',
    [key],
  );
  return row?.value;
}

export async function writeSetting(
  port: DatabasePort,
  key: string,
  value: string,
): Promise<void> {
  await port.run(
    `INSERT INTO app_setting (setting_key, value) VALUES (?, ?)
       ON CONFLICT(setting_key) DO UPDATE SET value = excluded.value`,
    [key, value],
  );
}

export async function writeUiLocale(port: DatabasePort, locale: Locale): Promise<void> {
  await writeSetting(port, UI_LOCALE_KEY, locale);
}

export async function writeUiScheme(port: DatabasePort, scheme: Scheme): Promise<void> {
  await writeSetting(port, UI_SCHEME_KEY, scheme);
}

export async function writeUiAccent(port: DatabasePort, accent: Accent): Promise<void> {
  await writeSetting(port, UI_ACCENT_KEY, accent);
}
