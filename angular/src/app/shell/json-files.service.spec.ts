import type { DatabaseApi } from '@/api/DatabaseApi';
import type { ElectronApi } from '@/api/ElectronApi';

import { JsonFilesService } from './json-files.service';

const database: DatabaseApi = {
  listAbilities: async () => [],
  listPacks: async () => [],
  importPack: async () => ({ status: 'blocked', blockers: [] }),
  exportPack: async () => '',
  removePack: async () => ({ removed: true }),
  listCharacters: async () => [],
  loadCharacter: async () => null,
  loadSheet: async () => null,
  saveCombatState: async () => undefined,
  saveCharacter: async (character) => character.uuid,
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
    startingEquipment: [],
  }),
  listClassOptions: async () => ({ feats: [], spells: [], weapons: [] }),
  listPremades: async () => [],
  getSpeciesDetail: async () => null,
  sqliteVersion: async () => '3.0.0',
};

describe('JSON file seam', () => {
  afterEach(() => {
    delete window.electronAPI;
  });

  it('picks the Electron channel when the preload exposes JSON files', async () => {
    const openJson = vi.fn(async () => ({ name: 'homebrew.json', contents: '{}' }));
    const saveJson = vi.fn(async () => true);
    const api: ElectronApi = {
      rendererReady: () => undefined,
      database,
      jsonFiles: { openJson, saveJson },
    };
    window.electronAPI = api;

    expect(await new JsonFilesService().openJson()).toEqual({
      name: 'homebrew.json',
      contents: '{}',
    });
    expect(openJson).toHaveBeenCalled();
  });
});
