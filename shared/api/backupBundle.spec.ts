import { characterFixture } from '../testing/character-fixture';
import { NodeSqlitePort } from '../testing/node-sqlite.port';
import { SRD_SQL, packFixture } from '../testing/pack-fixture';
import { openDatabase } from '../db/openDatabase';
import type { DatabaseApi } from './DatabaseApi';
import { createDatabaseApi } from './createDatabaseApi';

/** The bundle is the backup contract: one envelope, the same pack and character
 *  files the single-item export writes, restored through the same importers. */
describe('the backup bundle', () => {
  let port: NodeSqlitePort;
  let api: DatabaseApi;

  async function freshApi(): Promise<{ port: NodeSqlitePort; api: DatabaseApi }> {
    const fresh = new NodeSqlitePort();
    await openDatabase(fresh);
    return { port: fresh, api: createDatabaseApi(async () => fresh) };
  }

  beforeEach(async () => {
    ({ port, api } = await freshApi());
    await port.exec(SRD_SQL);
    expect((await api.importPack(JSON.stringify(packFixture))).status).toBe('ok');
    expect(await api.saveCharacter(characterFixture)).toBe(characterFixture.uuid);
  });

  afterEach(async () => {
    await port.close();
  });

  it('round-trips every character and installed pack into an empty database', async () => {
    const text = await api.exportBundle();
    const bundle = JSON.parse(text) as {
      format: string;
      formatVersion: number;
      characters: { character: { uuid: string } }[];
      packs: { source: { key: string } }[];
    };
    expect(bundle.format).toBe('ember-codex.bundle');
    expect(bundle.formatVersion).toBe(1);
    expect(bundle.characters.map((entry) => entry.character.uuid)).toEqual([
      characterFixture.uuid,
    ]);
    expect(bundle.packs.map((entry) => entry.source.key)).toEqual(
      expect.arrayContaining(['my-homebrew', 'srd-lite']),
    );

    const target = await freshApi();
    try {
      const restored = await target.api.restoreBundle(text);
      expect(restored.status).toBe('ok');
      if (restored.status !== 'ok') return;

      expect(restored.report.packs.added).toEqual(
        expect.arrayContaining(['my-homebrew', 'srd-lite']),
      );
      expect(restored.report.packs.refused).toEqual([]);
      expect(restored.report.characters.added).toEqual(['Thia']);
      expect(restored.report.characters.refused).toEqual([]);
      expect(await target.api.loadCharacter(characterFixture.uuid)).toEqual(characterFixture);
    } finally {
      await target.port.close();
    }
  });

  it('refuses a character whose pack the bundle did not carry', async () => {
    const text = JSON.stringify({
      format: 'ember-codex.bundle',
      formatVersion: 1,
      exportedAt: '2026-01-01T00:00:00.000Z',
      characters: [
        {
          format: 'ember-codex.character',
          formatVersion: 1,
          character: characterFixture,
        },
      ],
      packs: [],
    });

    const target = await freshApi();
    try {
      const restored = await target.api.restoreBundle(text);
      expect(restored.status).toBe('ok');
      if (restored.status !== 'ok') return;

      expect(restored.report.characters.added).toEqual([]);
      expect(restored.report.characters.refused).toEqual([
        { name: 'Thia', reason: expect.stringContaining('install pack "my-homebrew" first') },
      ]);
    } finally {
      await target.port.close();
    }
  });

  it('reports a file that is not a bundle as invalid', async () => {
    expect(await api.restoreBundle('{"format":"ember-codex.pack"}')).toEqual({
      status: 'invalid',
      problems: [expect.stringContaining('not an Ember Codex backup bundle')],
    });
    expect((await api.restoreBundle('{')).status).toBe('invalid');
  });
});
