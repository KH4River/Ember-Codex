// Preload runs in the renderer's context. It exposes the typed operations the
// renderer needs and nothing else: no SQL, no port, no schema.
import { contextBridge, ipcRenderer } from 'electron';

import type { ElectronApi } from '../shared/api/ElectronApi';
import type { ReadingState } from '../shared/api/RulebookApi';
import type { ImportProgress } from '../shared/packs/importPack';

let nextImportId = 1;

const api: ElectronApi = {
  rendererReady: () => ipcRenderer.send('renderer-ready'),
  database: {
    listAbilities: () => ipcRenderer.invoke('database:list-abilities'),
    listPacks: () => ipcRenderer.invoke('database:list-packs'),
    getSettings: () => ipcRenderer.invoke('database:get-settings'),
    setUiLocale: (locale) => ipcRenderer.invoke('database:set-ui-locale', locale),
    setUiScheme: (scheme) => ipcRenderer.invoke('database:set-ui-scheme', scheme),
    setUiAccent: (accent) => ipcRenderer.invoke('database:set-ui-accent', accent),
    setRollPreference: (kind, preference) =>
      ipcRenderer.invoke('database:set-roll-preference', kind, preference),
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
    exportPack: (slug, locale) => ipcRenderer.invoke('database:export-pack', slug, locale),
    importTranslation: (contents, locale) =>
      ipcRenderer.invoke('database:import-translation', contents, locale),
    applyContentLanguage: (locale) =>
      ipcRenderer.invoke('database:apply-content-language', locale),
    removePack: (slug, locale) => ipcRenderer.invoke('database:remove-pack', slug, locale),
    listCharacters: () => ipcRenderer.invoke('database:list-characters'),
    loadCharacter: (uuid) => ipcRenderer.invoke('database:load-character', uuid),
    loadSheet: (uuid) => ipcRenderer.invoke('database:load-sheet', uuid),
    saveCombatState: (uuid, state) =>
      ipcRenderer.invoke('database:save-combat-state', uuid, state),
    saveCharacter: (character, locale) =>
      ipcRenderer.invoke('database:save-character', character, locale),
    listPackEntries: () => ipcRenderer.invoke('database:list-pack-entries'),
    loadPackEntry: (kind, ref, copy) =>
      ipcRenderer.invoke('database:load-pack-entry', kind, ref, copy),
    listAuthoringOptions: () => ipcRenderer.invoke('database:list-authoring-options'),
    createPack: (details, locale) => ipcRenderer.invoke('database:create-pack', details, locale),
    editPack: (slug, details, locale) =>
      ipcRenderer.invoke('database:edit-pack', slug, details, locale),
    savePackEntry: (request, locale) =>
      ipcRenderer.invoke('database:save-pack-entry', request, locale),
    deletePackEntry: (kind, ref, locale) =>
      ipcRenderer.invoke('database:delete-pack-entry', kind, ref, locale),
    deleteCharacter: (uuid) => ipcRenderer.invoke('database:delete-character', uuid),
    exportCharacter: (uuid, locale) =>
      ipcRenderer.invoke('database:export-character', uuid, locale),
    importCharacter: (contents, options) =>
      ipcRenderer.invoke('database:import-character', contents, options),
    exportBundle: () => ipcRenderer.invoke('database:export-bundle'),
    restoreBundle: (contents, locale) =>
      ipcRenderer.invoke('database:restore-bundle', contents, locale),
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
    openJson: (locale) => ipcRenderer.invoke('file:open', locale),
    saveJson: (contents, suggestedName, locale) =>
      ipcRenderer.invoke('file:save', contents, suggestedName, locale),
  },
  portraitFiles: {
    pickPortrait: (locale) => ipcRenderer.invoke('portrait:pick', locale),
  },
  rulebook: {
    choose: (locale) => ipcRenderer.invoke('rulebook:choose', locale),
    clear: () => ipcRenderer.invoke('rulebook:clear'),
    state: () => ipcRenderer.invoke('rulebook:state'),
    draft: () => ipcRenderer.invoke('rulebook:draft'),
    saveDraft: (draft) => ipcRenderer.invoke('rulebook:save-draft', draft),
    page: (page) => ipcRenderer.invoke('rulebook:page', page),
    findPdf: (locale) => ipcRenderer.invoke('rulebook:find-pdf', locale),
    readBox: (page, box) => ipcRenderer.invoke('rulebook:read-box', page, box),
    readEntry: (kind, page, lines) => ipcRenderer.invoke('rulebook:read-entry', kind, page, lines),
    closePages: () => ipcRenderer.invoke('rulebook:close-pages'),
    onChange: (listener) => {
      const hear = (_event: unknown, state: ReadingState): void => listener(state);
      ipcRenderer.on('rulebook:state', hear);
      return () => {
        ipcRenderer.removeListener('rulebook:state', hear);
      };
    },
  },
};

contextBridge.exposeInMainWorld('electronAPI', api);
