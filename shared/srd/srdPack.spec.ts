import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import { importPack } from '../packs/importPack';
import { NodeSqlitePort } from '../testing/node-sqlite.port';

import { SRD_PACK_JSON } from './srdPack';

/** The generated pack is content: every mechanic it authors must survive the
 *  importer, including a number the API publishes outside the prose. */
describe('generated SRD pack', () => {
  let port: NodeSqlitePort;

  beforeEach(async () => {
    port = new NodeSqlitePort();
    await port.open();
    await runMigrations(port, MIGRATIONS);
    await importPack(port, JSON.parse(SRD_PACK_JSON));
  });

  afterEach(async () => {
    await port.close();
  });

  it('authors the Wood Elf speed increase as a speed effect', async () => {
    const rows = await port.all<{ speed_delta: number }>(
      `SELECT es.speed_delta
         FROM species_variant v
         JOIN feature f ON f.variant_id = v.id
         JOIN feature_effect fe ON fe.feature_id = f.id
         JOIN effect_speed es ON es.effect_id = fe.effect_id
        WHERE v.slug = 'elven-lineage-wood-elf'`,
    );

    expect(rows).toEqual([{ speed_delta: 5 }]);
  });

  it('does not invent a speed effect for a variant the API leaves alone', async () => {
    const rows = await port.all<{ speed_delta: number }>(
      `SELECT es.speed_delta
         FROM species_variant v
         JOIN feature f ON f.variant_id = v.id
         JOIN feature_effect fe ON fe.feature_id = f.id
         JOIN effect_speed es ON es.effect_id = fe.effect_id
        WHERE v.slug = 'elven-lineage-high-elf'`,
    );

    expect(rows).toEqual([]);
  });
});
