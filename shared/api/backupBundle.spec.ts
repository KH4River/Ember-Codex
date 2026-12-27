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

  it('reports its progress across packs and characters', async () => {
    const text = await api.exportBundle();
    const target = await freshApi();
    try {
      await target.port.exec(SRD_SQL);
      const percents: number[] = [];
      await target.api.restoreBundle(text, 'en', (progress) => percents.push(progress.percent));
      expect(percents.length).toBeGreaterThan(1);
      expect(percents.at(-1)).toBe(100);
      expect(Math.max(...percents)).toBe(100);
    } finally {
      await target.port.close();
    }
  });

  it('round-trips every character and installed pack into an empty database', async () => {
    await api.createPack({ name: 'Mine', version: '1', license: null, attribution: null });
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
      const own = (await target.api.listPacks()).filter((pack) => pack.isOwn);
      expect(own.map((pack) => pack.slug)).toEqual(['ember-custom', 'mine']);
      expect(restored.report.characters.added).toEqual(['Thia']);
      expect(restored.report.characters.refused).toEqual([]);
      expect(await target.api.loadCharacter(characterFixture.uuid)).toEqual(characterFixture);
    } finally {
      await target.port.close();
    }
  });

  it('refuses a character whose pack the bundle did not carry', async () => {    const text = JSON.stringify({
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

  it('reports an invalid bundle in the language it is given', async () => {
    expect(await api.restoreBundle('{"format":"ember-codex.pack"}', 'es')).toEqual({
      status: 'invalid',
      problems: ['este archivo no es una copia de seguridad de Ember Codex'],
    });
  });

  it('carries the UI language, mode and theme and restores them', async () => {
    await api.setUiLocale('es');
    await api.setUiScheme('light');
    await api.setUiAccent('rose');
    const text = await api.exportBundle();
    expect((JSON.parse(text) as { settings?: unknown }).settings).toEqual({
      uiLocale: 'es',
      uiScheme: 'light',
      uiAccent: 'rose',
    });

    const target = await freshApi();
    try {
      expect(await target.api.getSettings()).toEqual({
        uiLocale: 'en',
        uiScheme: 'dark',
        uiAccent: 'ember',
      });
      expect((await target.api.restoreBundle(text)).status).toBe('ok');
      expect(await target.api.getSettings()).toEqual({
        uiLocale: 'es',
        uiScheme: 'light',
        uiAccent: 'rose',
      });
    } finally {
      await target.port.close();
    }
  });

  it('carries the system mode and a utility theme', async () => {
    await api.setUiScheme('system');
    await api.setUiAccent('high-contrast');
    const text = await api.exportBundle();
    expect((JSON.parse(text) as { settings?: unknown }).settings).toEqual({
      uiLocale: 'en',
      uiScheme: 'system',
      uiAccent: 'high-contrast',
    });

    const target = await freshApi();
    try {
      expect((await target.api.restoreBundle(text)).status).toBe('ok');
      expect(await target.api.getSettings()).toEqual({
        uiLocale: 'en',
        uiScheme: 'system',
        uiAccent: 'high-contrast',
      });
    } finally {
      await target.port.close();
    }
  });

  it('keeps the installed settings when the bundle has no settings', async () => {
    await api.setUiLocale('es');
    await api.setUiScheme('light');
    await api.setUiAccent('rose');
    const text = JSON.stringify({
      format: 'ember-codex.bundle',
      formatVersion: 1,
      exportedAt: '2026-01-01T00:00:00.000Z',
      characters: [],
      packs: [],
    });

    expect((await api.restoreBundle(text)).status).toBe('ok');
    expect(await api.getSettings()).toEqual({
      uiLocale: 'es',
      uiScheme: 'light',
      uiAccent: 'rose',
    });
  });

  it('ignores a setting this build does not understand instead of refusing the bundle', async () => {
    const text = JSON.stringify({
      format: 'ember-codex.bundle',
      formatVersion: 1,
      exportedAt: '2026-01-01T00:00:00.000Z',
      settings: { uiLocale: 'fr', uiScheme: 'sepia', uiAccent: 'blue' },
      characters: [],
      packs: [],
    });

    expect((await api.restoreBundle(text)).status).toBe('ok');
    expect(await api.getSettings()).toEqual({
      uiLocale: 'en',
      uiScheme: 'dark',
      uiAccent: 'ember',
    });
  });

  it('restores a theme from a bundle that carries no language', async () => {
    const text = JSON.stringify({
      format: 'ember-codex.bundle',
      formatVersion: 1,
      exportedAt: '2026-01-01T00:00:00.000Z',
      settings: { uiAccent: 'grove' },
      characters: [],
      packs: [],
    });

    expect((await api.restoreBundle(text)).status).toBe('ok');
    expect(await api.getSettings()).toEqual({
      uiLocale: 'en',
      uiScheme: 'dark',
      uiAccent: 'grove',
    });
  });

  it('reads the brightness the first theme build wrote as uiTheme', async () => {
    const text = JSON.stringify({
      format: 'ember-codex.bundle',
      formatVersion: 1,
      exportedAt: '2026-01-01T00:00:00.000Z',
      settings: { uiTheme: 'light' },
      characters: [],
      packs: [],
    });

    expect((await api.restoreBundle(text)).status).toBe('ok');
    expect(await api.getSettings()).toEqual({
      uiLocale: 'en',
      uiScheme: 'light',
      uiAccent: 'ember',
    });
  });
});
