// Preload runs in the renderer's context. It exposes the typed operations the
// renderer needs and nothing else: no SQL, no port, no schema.
import { contextBridge, ipcRenderer } from 'electron';

import type { ElectronApi } from '../shared/api/ElectronApi';
import type { ImportProgress } from '../shared/packs/importPack';

let nextImportId = 1;

const api: ElectronApi = {
  rendererReady: () => ipcRenderer.send('renderer-ready'),
  database: {
    listAbilities: () => ipcRenderer.invoke('database:list-abilities'),
    listPacks: () => ipcRenderer.invoke('database:list-packs'),
    importPack: (contents, options, onProgress) => {
      if (onProgress === undefined) {
        return ipcRenderer.invoke('database:import-pack', contents, options);
      }
      const requestId = nextImportId++;
      const listener = (
        _event: unknown,
        received: unknown,
        progress: ImportProgress,
      ): void => {
        if (received === requestId) onProgress(progress);
      };
      ipcRenderer.on('database:import-progress', listener);
      return ipcRenderer
        .invoke('database:import-pack', contents, options, requestId)
        .finally(() => {
          ipcRenderer.removeListener('database:import-progress', listener);
        });
    },
    exportPack: (slug) => ipcRenderer.invoke('database:export-pack', slug),
    removePack: (slug) => ipcRenderer.invoke('database:remove-pack', slug),
    listCharacters: () => ipcRenderer.invoke('database:list-characters'),
    loadCharacter: (uuid) => ipcRenderer.invoke('database:load-character', uuid),
    loadSheet: (uuid) => ipcRenderer.invoke('database:load-sheet', uuid),
    saveCombatState: (uuid, state) =>
      ipcRenderer.invoke('database:save-combat-state', uuid, state),
    saveCharacter: (character) => ipcRenderer.invoke('database:save-character', character),
    deleteCharacter: (uuid) => ipcRenderer.invoke('database:delete-character', uuid),
    exportCharacter: (uuid) => ipcRenderer.invoke('database:export-character', uuid),
    importCharacter: (contents, options) =>
      ipcRenderer.invoke('database:import-character', contents, options),
    exportBundle: () => ipcRenderer.invoke('database:export-bundle'),
    restoreBundle: (contents) => ipcRenderer.invoke('database:restore-bundle', contents),
    listOrigins: () => ipcRenderer.invoke('database:list-origins'),
    listClasses: () => ipcRenderer.invoke('database:list-classes'),
    listCreationContent: () => ipcRenderer.invoke('database:list-creation-content'),
    listPremades: () => ipcRenderer.invoke('database:list-premades'),
    listClassOptions: (classRef) =>
      ipcRenderer.invoke('database:list-class-options', classRef),
    getSpeciesDetail: (speciesRef) =>
      ipcRenderer.invoke('database:get-species-detail', speciesRef),
    sqliteVersion: () => ipcRenderer.invoke('database:sqlite-version'),
  },
  jsonFiles: {
    openJson: () => ipcRenderer.invoke('file:open'),
    saveJson: (contents, suggestedName) =>
      ipcRenderer.invoke('file:save', contents, suggestedName),
  },
};

contextBridge.exposeInMainWorld('electronAPI', api);
