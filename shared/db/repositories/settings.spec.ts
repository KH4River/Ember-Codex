import { openDatabase } from '../openDatabase';
import { NodeSqlitePort } from '../../testing/node-sqlite.port';

import {
  readSettings,
  writeRollPreference,
  writeUiAccent,
  writeUiLocale,
  writeUiScheme,
} from './settings';

/** The settings table is text-only, and the reader is the one place a row is
 *  turned back into a locale or a theme choice: a value this build does not
 *  know must not stop the app from opening. */
describe('the settings repository', () => {
  let port: NodeSqlitePort;

  beforeEach(async () => {
    port = new NodeSqlitePort();
    await openDatabase(port);
  });

  afterEach(async () => {
    await port.close();
  });

  it('reads the shipped defaults from a database the migration just created', async () => {
    expect(await readSettings(port)).toEqual({
      uiLocale: 'en',
      uiScheme: 'dark',
      uiAccent: 'ember',
    });
  });

  it('round-trips an advantage habit and ignores one it cannot read', async () => {
    await writeRollPreference(port, 'weapon_attack', 'always');
    await writeRollPreference(port, 'save', 'ask');
    await port.run(
      "INSERT INTO app_setting (setting_key, value) VALUES ('advantage.initiative', 'sometimes')",
    );

    expect((await readSettings(port)).rollPreferences).toEqual({
      weapon_attack: 'always',
      save: 'ask',
    });
  });

  it('round-trips the UI language', async () => {
    await writeUiLocale(port, 'es');
    expect(await readSettings(port)).toEqual({
      uiLocale: 'es',
      uiScheme: 'dark',
      uiAccent: 'ember',
    });
  });

  it('round-trips the scheme and accent', async () => {
    await writeUiScheme(port, 'light');
    await writeUiAccent(port, 'rose');
    expect(await readSettings(port)).toEqual({
      uiLocale: 'en',
      uiScheme: 'light',
      uiAccent: 'rose',
    });
  });

  it('round-trips a pastel theme as a shipped accent, not an unknown row', async () => {
    await writeUiAccent(port, 'pastel-grove');
    expect(await readSettings(port)).toEqual({
      uiLocale: 'en',
      uiScheme: 'dark',
      uiAccent: 'pastel-grove',
    });
  });

  it('round-trips the system mode and a utility theme', async () => {
    await writeUiScheme(port, 'system');
    await writeUiAccent(port, 'high-contrast');
    expect(await readSettings(port)).toEqual({
      uiLocale: 'en',
      uiScheme: 'system',
      uiAccent: 'high-contrast',
    });
  });

  it('reads the brightness the first theme build stored under ui_theme', async () => {
    await port.run(
      `INSERT INTO app_setting (setting_key, value) VALUES ('ui_theme', 'light')
         ON CONFLICT(setting_key) DO UPDATE SET value = excluded.value`,
    );
    expect(await readSettings(port)).toEqual({
      uiLocale: 'en',
      uiScheme: 'light',
      uiAccent: 'ember',
    });
  });

  it('falls back to English and the shipped theme for rows it cannot understand', async () => {
    await port.run(`UPDATE app_setting SET value = 'fr' WHERE setting_key = 'ui_locale'`);
    await port.run(
      `INSERT INTO app_setting (setting_key, value) VALUES ('ui_scheme', 'sepia')
         ON CONFLICT(setting_key) DO UPDATE SET value = excluded.value`,
    );
    await port.run(
      `INSERT INTO app_setting (setting_key, value) VALUES ('ui_accent', 'blue')
         ON CONFLICT(setting_key) DO UPDATE SET value = excluded.value`,
    );
    expect(await readSettings(port)).toEqual({
      uiLocale: 'en',
      uiScheme: 'dark',
      uiAccent: 'ember',
    });
  });

  it('falls back to English and the shipped theme when the rows are missing', async () => {
    await writeUiLocale(port, 'es');
    await writeUiScheme(port, 'light');
    await writeUiAccent(port, 'rose');
    await port.run(`DELETE FROM app_setting`);
    expect(await readSettings(port)).toEqual({
      uiLocale: 'en',
      uiScheme: 'dark',
      uiAccent: 'ember',
    });
  });
});
