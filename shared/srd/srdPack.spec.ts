import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import type { PackFile } from '../models/ContentPack';
import { importPack } from '../packs/importPack';
import { NodeSqlitePort } from '../testing/node-sqlite.port';

import { SRD_PACK_JSON } from './srdPack';
import { SRD_PACK_ES_JSON } from './srdPackEs';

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

  it('labels Paladin and Ranger as half casters in both editions', () => {
    for (const json of [SRD_PACK_JSON, SRD_PACK_ES_JSON]) {
      const pack = JSON.parse(json) as PackFile;
      const halfCasters = pack.classes
        ?.filter((entry) => entry.castingProgression === 'half')
        .map((entry) => entry.key)
        .sort();

      expect(halfCasters).toEqual(['paladin', 'ranger']);
    }
  });

  it('keeps a Spanish class table as rows, not a colon run', () => {
    const pack = JSON.parse(SRD_PACK_ES_JSON) as PackFile;
    const spellcasting = pack.classes
      ?.find((entry) => entry.key === 'sorcerer')
      ?.features?.find((entry) => entry.key === 'sorcerer-spellcasting');
    const description = spellcasting?.description ?? '';

    // The sheet renders a description as prose, so a markdown separator row
    // reaches the player as a line of dashes and colons.
    expect(description).not.toMatch(/^[| \t:-]*-[| \t:-]*$/m);
    expect(description).toContain('Nivel | Bonificador por competencia');
  });

  it('names the Spanish edition’s mechanics after the feature that owns them', () => {
    const pack = JSON.parse(SRD_PACK_ES_JSON) as PackFile;
    const innate = pack.classes
      ?.find((entry) => entry.key === 'sorcerer')
      ?.features?.find((entry) => entry.key === 'sorcerer-innate-sorcery');
    const effect = pack.effects?.find((entry) => entry.key === 'innate-sorcery');
    const step = innate?.actions?.[0]?.steps?.[0];

    // The translation renames the feature, so the pool, the activation step and
    // the effect it starts must follow it; one mechanic, one name.
    expect(innate?.resources?.[0]?.name).toBe('Hechicería innata');
    expect(step?.kind === 'apply_effect' ? step.name : null).toBe('Hechicería innata');
    expect(effect?.name).toBe('Hechicería innata');
  });
});
