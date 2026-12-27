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
import { listPackEntries, readAuthoringOptions } from '../db/repositories/authoring';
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
import {
  createPack,
  deletePackEntry,
  editPack,
  loadPackEntry,
  savePackEntry,
} from '../packs/ownPacks';
import { removePack } from '../packs/removePack';
import { importTranslation } from '../packs/translation';
import { applyContentLanguage } from '../srd/contentLanguage';
import { exportBundle, restoreBundle } from './backupBundle';

import type { DatabaseApi } from './DatabaseApi';

type Port = () => Promise<DatabasePort>;

/** The one implementation of the renderer contract. Every shell calls it with
 *  its own ports, so the behaviour is the same on all of them. A shell with one
 *  connection passes only the writer. */
export function createDatabaseApi(
  writer: Port,
  reader: Port = writer,
  bulk: Port = writer,
): DatabaseApi {
  /** On a connection of its own an export reads inside one transaction, so a
   *  save made while it runs is not mixed into it. */
  async function exporting<T>(read: (port: DatabasePort) => Promise<T>): Promise<T> {
    const port = await bulk();
    if (port === (await writer())) return read(port);
    await port.exec('BEGIN');
    try {
      return await read(port);
    } finally {
      await port.exec('COMMIT');
    }
  }

  return {
    async listAbilities() {
      return listAbilities(await reader());
    },

    async getSettings() {
      return readSettings(await reader());
    },

    async setUiLocale(locale) {
      if (!isLocale(locale)) throw new TypeError('unknown UI locale');
      await writeUiLocale(await writer(), locale);
    },

    async setUiScheme(scheme) {
      if (!isScheme(scheme)) throw new TypeError('unknown UI scheme');
      await writeUiScheme(await writer(), scheme);
    },

    async setUiAccent(accent) {
      if (!isAccent(accent)) throw new TypeError('unknown UI accent');
      await writeUiAccent(await writer(), accent);
    },

    async setRollPreference(kind, preference) {
      if (!isRollKind(kind) || !isAdvantagePreference(preference)) {
        throw new TypeError('unknown advantage preference');
      }
      await writeRollPreference(await writer(), kind, preference);
    },

    async listPacks() {
      return listPacks(await reader());
    },

    async importPack(contents, options, onProgress) {
      return importPackResult(await writer(), contents, options, onProgress);
    },

    async exportPack(slug, locale) {
      return exporting((port) => exportPack(port, slug, serverTranslator(locale)));
    },

    async importTranslation(contents, locale) {
      return importTranslation(await writer(), contents, locale);
    },

    async applyContentLanguage(locale) {
      return applyContentLanguage(await writer(), locale);
    },

    async removePack(slug, locale) {
      return removePack(await writer(), slug, serverTranslator(locale));
    },

    async listCharacters() {
      return listCharacters(await reader());
    },

    async loadCharacter(uuid) {
      return (await loadCharacter(await reader(), uuid)) ?? null;
    },

    async loadSheet(uuid) {
      return (await loadSheet(await reader(), uuid)) ?? null;
    },

    async saveCombatState(uuid, state) {
      await saveCombatState(await writer(), uuid, state);
    },

    async saveCharacter(character, locale) {
      return saveCharacter(await writer(), character, {}, serverTranslator(locale));
    },

    async createCustomItem(input, locale) {
      return createCustomItem(await writer(), input, serverTranslator(locale));
    },

    async listItemFormOptions() {
      return readItemFormOptions(await reader());
    },

    async listPackEntries() {
      return listPackEntries(await reader());
    },

    async loadPackEntry(kind, ref, copy) {
      return loadPackEntry(await reader(), kind, ref, copy);
    },

    async listAuthoringOptions() {
      return readAuthoringOptions(await reader());
    },

    async createPack(details, locale = 'en') {
      return createPack(await writer(), details, locale, serverTranslator(locale));
    },

    async editPack(slug, details, locale) {
      return editPack(await writer(), slug, details, serverTranslator(locale));
    },

    async savePackEntry(request, locale = 'en') {
      return savePackEntry(await writer(), request, locale, serverTranslator(locale));
    },

    async deletePackEntry(kind, ref, locale) {
      return deletePackEntry(await writer(), kind, ref, serverTranslator(locale));
    },

    async deleteCharacter(uuid) {
      return deleteCharacter(await writer(), uuid);
    },

    async exportCharacter(uuid, locale) {
      return exporting((port) => exportCharacter(port, uuid, locale));
    },

    async importCharacter(contents, options) {
      return importCharacterResult(await writer(), contents, options);
    },

    async exportBundle() {
      return exporting(exportBundle);
    },

    async restoreBundle(contents, locale, onProgress) {
      return restoreBundle(await writer(), contents, locale, onProgress);
    },

    async listOrigins() {
      return listOrigins(await reader());
    },

    async listClasses() {
      return listClasses(await reader());
    },

    async listCreationContent() {
      return listCreationContent(await reader());
    },

    async listPremades() {
      return listPremades(await reader());
    },

    async listClassOptions(classRef) {
      return listClassOptions(await reader(), classRef);
    },

    async getSpeciesDetail(speciesRef) {
      return getSpeciesDetail(await reader(), speciesRef);
    },

    async sqliteVersion() {
      return sqliteVersion(await reader());
    },
  };
}
