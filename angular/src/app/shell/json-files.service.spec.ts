import { TestBed } from '@angular/core/testing';

import type { DatabaseApi } from '@/api/DatabaseApi';
import type { ElectronApi } from '@/api/ElectronApi';

import { JsonFilesService } from './json-files.service';

const noOptions = {} as Awaited<ReturnType<DatabaseApi['listAuthoringOptions']>>;

const database: DatabaseApi = {
  listAbilities: async () => [],
  getSettings: async () => ({ uiLocale: 'en', uiScheme: 'dark', uiAccent: 'ember' }),
  setUiLocale: async () => undefined,
  setUiScheme: async () => undefined,
  setUiAccent: async () => undefined,
  setRollPreference: async () => undefined,
  listPacks: async () => [],
  importPack: async () => ({ status: 'blocked', blockers: [] }),
  exportPack: async () => '',
  importTranslation: async () => ({
    status: 'invalid',
    problems: [],
  }),
  applyContentLanguage: async () => ({ status: 'unchanged', locale: 'en' }),
  removePack: async () => ({ removed: true }),
  listCharacters: async () => [],
  loadCharacter: async () => null,
  loadSheet: async () => null,
  saveCombatState: async () => undefined,
  saveCharacter: async (character) => character.uuid,
  createCustomItem: async () => ({ ok: false, problems: [] }),
  listItemFormOptions: async () => ({
    abilities: [],
    categories: [],
    damageTypes: [],
    masteries: [],
    properties: [],
    rollScopes: [],
    conditions: [],
    languages: [],
    classes: [],
    ammunition: [],
  }),
  listPackEntries: async () => [],
  loadPackEntry: async () => null,
  listAuthoringOptions: async () => noOptions,
  createPack: async () => ({ ok: false, problems: [] }),
  editPack: async () => ({ ok: false, problems: [] }),
  savePackEntry: async () => ({ ok: false, problems: [] }),
  deletePackEntry: async () => ({ ok: false, problems: [] }),
  deleteCharacter: async () => true,
  exportCharacter: async () => '',
  importCharacter: async () => ({ status: 'blocked', blockers: [] }),
  exportBundle: async () => '',
  restoreBundle: async () => ({ status: 'invalid', problems: [] }),
  listOrigins: async () => ({ species: [], backgrounds: [] }),
  listClasses: async () => [],
  listCreationContent: async () => ({
    skills: [],
    tools: [],
    items: [],
    conditions: [],
    languages: [],
    backgrounds: [],
    originFeats: [],
    feats: [],
    startingEquipment: [],
  }),
  listClassOptions: async () => ({ feats: [], spells: [], weapons: [] }),
  listPremades: async () => [],
  getSpeciesDetail: async () => null,
  sqliteVersion: async () => '3.0.0',
};

describe('JSON file seam', () => {
  beforeEach(() => {
    // The service reads the locale from storage, which other spec files share.
    localStorage.clear();
    localStorage.setItem('ember-codex.ui-locale', 'en');
  });

  afterEach(() => {
    delete window.electronAPI;
    localStorage.clear();
  });

  /** The service injects the locale, so it comes from TestBed rather than
   *  from `new`; only the driver's error text uses that locale. */
  const createService = (): JsonFilesService => TestBed.inject(JsonFilesService);

  it('picks the Electron channel when the preload exposes JSON files', async () => {
    const openJson = vi.fn(async () => ({ name: 'homebrew.json', contents: '{}' }));
    const saveJson = vi.fn(async () => true);
    const api: ElectronApi = {
      rendererReady: () => undefined,
      database,
      jsonFiles: { openJson, saveJson },
      portraitFiles: { pickPortrait: async () => null },
    };
    window.electronAPI = api;

    expect(await createService().openJson()).toEqual({
      name: 'homebrew.json',
      contents: '{}',
    });
    expect(openJson).toHaveBeenCalledWith('en');
  });
});
