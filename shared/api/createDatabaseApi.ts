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
import { importCharacterResult } from '../characters/importCharacterResult';
import { listPacks } from '../db/repositories/sources';
import { loadSheet, saveCombatState } from '../db/repositories/sheet';
import { sqliteVersion } from '../db/sqliteVersion';
import { saveCharacter } from '../characters/saveCharacter';
import { exportPack } from '../packs/exportPack';
import { importPackResult } from '../packs/importPackResult';
import { removePack } from '../packs/removePack';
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

    async listPacks() {
      return listPacks(await port());
    },

    async importPack(contents, options, onProgress) {
      return importPackResult(await port(), contents, options, onProgress);
    },

    async exportPack(slug) {
      return exportPack(await port(), slug);
    },

    async removePack(slug) {
      return removePack(await port(), slug);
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

    async saveCharacter(character) {
      return saveCharacter(await port(), character);
    },

    async deleteCharacter(uuid) {
      return deleteCharacter(await port(), uuid);
    },

    async exportCharacter(uuid) {
      return exportCharacter(await port(), uuid);
    },

    async importCharacter(contents, options) {
      return importCharacterResult(await port(), contents, options);
    },

    async exportBundle() {
      return exportBundle(await port());
    },

    async restoreBundle(contents) {
      return restoreBundle(await port(), contents);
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
