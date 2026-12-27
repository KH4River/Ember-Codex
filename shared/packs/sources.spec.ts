import { NodeSqlitePort } from '../testing/node-sqlite.port';
import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import { getPack, listPacks } from '../db/repositories/sources';
import { exportPack } from './exportPack';
import { importPack } from './importPack';
import { SRD_SQL, packFixture } from '../testing/pack-fixture';

/** The list is the pack table as a user sees it: the successor pointer is the
 *  only thing the source table holds that a row has to explain. */
describe('pack sources', () => {
  let port: NodeSqlitePort;

  beforeEach(async () => {
    port = new NodeSqlitePort();
    await port.open();
    await runMigrations(port, MIGRATIONS);
    await port.exec(SRD_SQL);
  });

  afterEach(async () => {
    await port.close();
  });

  it('lists every source ordered by slug, including the authored pack', async () => {
    await importPack(port, packFixture);

    expect(await listPacks(port)).toEqual([
      {
        slug: 'ember-custom',
        name: 'Custom items',
        version: '1',
        locale: 'en',
        importedAt: expect.any(String),
        supersededBy: null,
        license: null,
        attribution: null,
        isOwn: true,
      },
      {
        slug: 'my-homebrew',
        name: 'My Homebrew',
        version: '1.0.0',
        locale: 'en',
        importedAt: expect.any(String),
        supersededBy: null,
        license: packFixture.source.license,
        attribution: packFixture.source.attribution,
        isOwn: false,
      },
      {
        slug: 'srd-lite',
        name: 'SRD Lite',
        version: '1.0',
        locale: 'en',
        importedAt: expect.any(String),
        supersededBy: null,
        license: null,
        attribution: null,
        isOwn: false,
      },
    ]);
  });

  it('stores, lists and exports the edition language', async () => {
    await importPack(port, {
      ...packFixture,
      source: { ...packFixture.source, locale: 'es' },
    });

    expect(await getPack(port, 'my-homebrew')).toMatchObject({ locale: 'es' });
    expect(JSON.parse(await exportPack(port, 'my-homebrew')).source.locale).toBe('es');
  });

  it('reports the successor slug after keeping both versions', async () => {
    await importPack(port, packFixture);
    await importPack(port, packFixture, { mode: 'keep-both', newSlug: 'my-homebrew-2' });

    const packs = await listPacks(port);
    expect(packs.map((pack) => [pack.slug, pack.supersededBy])).toEqual([
      ['ember-custom', null],
      ['my-homebrew', 'my-homebrew-2'],
      ['my-homebrew-2', null],
      ['srd-lite', null],
    ]);
    expect(await getPack(port, 'my-homebrew-2')).toMatchObject({
      name: 'My Homebrew',
      supersededBy: null,
      license: packFixture.source.license,
      attribution: packFixture.source.attribution,
    });
  });
});
