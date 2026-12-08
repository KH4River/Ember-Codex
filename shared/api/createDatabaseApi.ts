import { isAdvantagePreference, isRollKind } from '../models/Advantage';
import type { DatabasePort } from '../db/DatabasePort';
import { listAbilities } from '../db/repositories/abilities';
import {
  deleteCharacter,
  listCharacters,
  loadCharacter,
} from '../db/repositories/characters';
import {
  getSpeciesDetail,
  listClassOptions,
  listClasses,
  listCreationContent,
  listOrigins,
  listPremades,
} from '../db/repositories/creation-choices';
import { exportCharacter } from '../characters/exportCharacter';
import { createCustomItem } from '../characters/customItems';
import { readItemFormOptions } from '../db/repositories/items';
import { importCharacterResult } from '../characters/importCharacterResult';
import { listPacks } from '../db/repositories/sources';
import {
  readSettings,
  writeRollPreference,
  writeUiAccent,
  writeUiLocale,
  writeUiScheme,
} from '../db/repositories/settings';
import { loadSheet, saveCombatState } from '../db/repositories/sheet';
import { sqliteVersion } from '../db/sqliteVersion';
import { saveCharacter } from '../characters/saveCharacter';
import { isLocale } from '../i18n/messages';
import { isAccent, isScheme } from '../models/Theme';
import { serverTranslator } from '../i18n/server';
import { exportPack } from '../packs/exportPack';
import { importPackResult } from '../packs/importPackResult';
import { removePack } from '../packs/removePack';
import { importTranslation } from '../packs/translation';
import { applyContentLanguage } from '../srd/contentLanguage';
import { exportBundle, restoreBundle } from './backupBundle';

import type { DatabaseApi } from './DatabaseApi';

/** The one implementation of the renderer contract. Electron main and the
 *  mobile worker both call it with their own DatabasePort, so the behaviour is
 *  the same on both shells. */
export function createDatabaseApi(port: () => Promise<DatabasePort>): DatabaseApi {
  return {
    async listAbilities() {
      return listAbilities(await port());
    },

    async getSettings() {
      return readSettings(await port());
    },

    async setUiLocale(locale) {
      if (!isLocale(locale)) throw new TypeError('unknown UI locale');
      await writeUiLocale(await port(), locale);
    },

    async setUiScheme(scheme) {
      if (!isScheme(scheme)) throw new TypeError('unknown UI scheme');
      await writeUiScheme(await port(), scheme);
    },

    async setUiAccent(accent) {
      if (!isAccent(accent)) throw new TypeError('unknown UI accent');
      await writeUiAccent(await port(), accent);
    },

    async setRollPreference(kind, preference) {
      if (!isRollKind(kind) || !isAdvantagePreference(preference)) {
        throw new TypeError('unknown advantage preference');
      }
      await writeRollPreference(await port(), kind, preference);
    },

    async listPacks() {
      return listPacks(await port());
    },

    async importPack(contents, options, onProgress) {
      return importPackResult(await port(), contents, options, onProgress);
    },

    async exportPack(slug, locale) {
      return exportPack(await port(), slug, serverTranslator(locale));
    },

    async importTranslation(contents, locale) {
      return importTranslation(await port(), contents, locale);
    },

    async applyContentLanguage(locale) {
      return applyContentLanguage(await port(), locale);
    },

    async removePack(slug, locale) {
      return removePack(await port(), slug, serverTranslator(locale));
    },

    async listCharacters() {
      return listCharacters(await port());
    },

    async loadCharacter(uuid) {
      return (await loadCharacter(await port(), uuid)) ?? null;
    },

    async loadSheet(uuid) {
      return (await loadSheet(await port(), uuid)) ?? null;
    },

    async saveCombatState(uuid, state) {
      await saveCombatState(await port(), uuid, state);
    },

    async saveCharacter(character, locale) {
      return saveCharacter(await port(), character, {}, serverTranslator(locale));
    },

    async createCustomItem(input, locale) {
      return createCustomItem(await port(), input, serverTranslator(locale));
    },

    async listItemFormOptions() {
      return readItemFormOptions(await port());
    },

    async deleteCharacter(uuid) {
      return deleteCharacter(await port(), uuid);
    },

    async exportCharacter(uuid, locale) {
      return exportCharacter(await port(), uuid, locale);
    },

    async importCharacter(contents, options) {
      return importCharacterResult(await port(), contents, options);
    },

    async exportBundle() {
      return exportBundle(await port());
    },

    async restoreBundle(contents, locale) {
      return restoreBundle(await port(), contents, locale);
    },

    async listOrigins() {
      return listOrigins(await port());
    },

    async listClasses() {
      return listClasses(await port());
    },

    async listCreationContent() {
      return listCreationContent(await port());
    },

    async listPremades() {
      return listPremades(await port());
    },

    async listClassOptions(classRef) {
      return listClassOptions(await port(), classRef);
    },

    async getSpeciesDetail(speciesRef) {
      return getSpeciesDetail(await port(), speciesRef);
    },

    async sqliteVersion() {
      return sqliteVersion(await port());
    },
  };
}
