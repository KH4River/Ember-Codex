import type { DatabasePort } from '../db/DatabasePort';
import { openDatabase } from '../db/openDatabase';
import { characterFixture } from '../testing/character-fixture';
import { NodeSqlitePort } from '../testing/node-sqlite.port';
import { SRD_SQL, packFixture } from '../testing/pack-fixture';
import { createDatabaseApi } from './createDatabaseApi';
import type { DatabaseApi } from './DatabaseApi';

const CHANGES = /^\s*(INSERT|UPDATE|DELETE|REPLACE)/i;

/** Counts the moments a reader on another connection could see something new:
 *  each commit, and each change made outside a transaction. */
function countingCommits(port: DatabasePort) {
  let open = false;
  let commits = 0;
  const note = (sql: string) => {
    if (sql.startsWith('BEGIN')) open = true;
    if (sql.startsWith('COMMIT')) commits++;
    if (sql.startsWith('COMMIT') || sql.startsWith('ROLLBACK')) open = false;
    if (!open && CHANGES.test(sql)) commits++;
  };
  const counted: DatabasePort = {
    open: () => port.open(),
    close: () => port.close(),
    exec: (sql) => (note(sql), port.exec(sql)),
    run: (sql, params) => (note(sql), port.run(sql, params)),
    runMany: (statements) => {
      statements.forEach((statement) => note(statement.sql));
      return port.runMany(statements);
    },
    all: (sql, params) => (note(sql), port.all(sql, params)),
    get: (sql, params) => (note(sql), port.get(sql, params)),
  };
  return { counted, commits: () => commits, reset: () => (commits = 0) };
}

const translation = JSON.stringify({
  format: 'ember-codex.translation',
  formatVersion: 1,
  source: 'my-homebrew',
  locale: 'es',
  entries: { 'skill/skyriding': { name: 'Cabalgar por el cielo' } },
});

const combatSave = {
  hp: { max: 10, current: 4, temp: 0 },
  experiencePoints: 0,
  inspiration: true,
  rests: { short: 1, long: 0 },
  items: [],
  goldCp: 0,
  resources: [],
  activeEffects: [],
  concentration: null,
  combat: { round: 1, turn: 1, active: true, deathSaveSuccesses: 0, deathSaveFailures: 0 },
  conditions: [],
  uses: [],
  actionUses: [],
  spellSlots: [],
  rollLog: [],
  armourClassOverride: null,
  speedOverride: null,
  rollPreferences: {},
} as unknown as Parameters<DatabaseApi['saveCombatState']>[1];

const uuid = characterFixture.uuid;

const packDetails = { name: 'Mine', version: '1', license: null, attribution: null };

const WRITES: [string, (api: DatabaseApi) => Promise<unknown>][] = [
  ['saveCharacter', (api) => api.saveCharacter({ ...characterFixture, name: 'Again' })],
  ['saveCombatState', (api) => api.saveCombatState(uuid, combatSave)],
  [
    'createCustomItem',
    (api) =>
      api.createCustomItem({
        name: 'Key',
        description: '',
        weight: 0,
        costCp: 0,
        requiresAttunement: false,
      }),
  ],
  ['createPack', (api) => api.createPack(packDetails)],
  ['editPack', (api) => api.editPack('ember-custom', packDetails)],
  [
    'savePackEntry',
    (api) =>
      api.savePackEntry({
        target: { newPack: packDetails },
        kind: 'item',
        entry: { key: 'key', name: 'Key', weight: 0, costCp: 0, requiresAttunement: false },
      }),
  ],
  ['deletePackEntry', (api) => api.deletePackEntry('item', 'ember-custom/none')],
  [
    'importCharacter',
    async (api) => api.importCharacter(await api.exportCharacter(uuid), { mode: 'replace' }),
  ],
  ['deleteCharacter', (api) => api.deleteCharacter(uuid)],
  ['importPack', (api) => api.importPack(JSON.stringify(packFixture), { mode: 'replace' })],
  ['importTranslation', (api) => api.importTranslation(translation)],
  ['setUiLocale', (api) => api.setUiLocale('es')],
  ['setUiScheme', (api) => api.setUiScheme('dark')],
  ['setUiAccent', async (api) => api.setUiAccent((await api.getSettings()).uiAccent)],
  ['setRollPreference', (api) => api.setRollPreference('save', 'always')],
];

// applyContentLanguage and restoreBundle commit more than once, so the
// scheduler holds reads for them.
describe('a reader never sees half a write', () => {
  let port: NodeSqlitePort;
  let commits: ReturnType<typeof countingCommits>;
  let api: DatabaseApi;

  beforeEach(async () => {
    port = new NodeSqlitePort();
    await openDatabase(port);
    await port.exec(SRD_SQL);
    commits = countingCommits(port);
    api = createDatabaseApi(async () => commits.counted);
    await api.importPack(JSON.stringify(packFixture));
    await api.saveCharacter(characterFixture);
    commits.reset();
  });

  afterEach(() => port.close());

  it.each(WRITES)('%s commits once', async (_name, write) => {
    await write(api);

    expect(commits.commits()).toBe(1);
  });

  it('removePack commits once', async () => {
    await api.deleteCharacter(uuid);
    commits.reset();

    expect(await api.removePack('my-homebrew')).toEqual({ removed: true });
    expect(commits.commits()).toBe(1);
  });
});
