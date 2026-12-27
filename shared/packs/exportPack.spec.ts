import { NodeSqlitePort } from '../testing/node-sqlite.port';
import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import { exportPack } from './exportPack';
import { importPack } from './importPack';
import { FIXTURE_SQL, packFixture } from '../testing/pack-fixture';

describe('exporting a pack', () => {
  let port: NodeSqlitePort;

  beforeEach(async () => {
    port = new NodeSqlitePort();
    await port.open();
    await runMigrations(port, MIGRATIONS);
    await port.exec(FIXTURE_SQL);
  });

  afterEach(async () => {
    await port.close();
  });

  it('gives back the pack it was pointed at', async () => {
    const exported = JSON.parse(await exportPack(port, 'my-homebrew'));
    expect(exported).toEqual(packFixture);
  });

  it('writes the same bytes every time', async () => {
    expect(await exportPack(port, 'my-homebrew')).toBe(await exportPack(port, 'my-homebrew'));
  });

  it('names the pack it cannot find', async () => {
    await expect(exportPack(port, 'srd-9')).rejects.toThrow('no pack named "srd-9" is installed');
  });

  it('round-trips the choices a feat declares', async () => {
    const pack = {
      format: 'ember-codex.pack',
      formatVersion: 1,
      source: {
        key: 'feat-pack',
        name: 'Feat Pack',
        version: '1',
        locale: 'en',
        license: null,
        attribution: null,
      },
      feats: [
        {
          key: 'ritual-caster',
          name: 'Ritual Caster',
          description: 'A feat with a score choice and a ritual list.',
          category: 'general',
          choices: [
            {
              key: 'ability',
              kind: 'ability',
              choose: 1,
              abilityBonus: 1,
              options: [{ ability: 'INT' }, { ability: 'WIS' }, { ability: 'CHA' }],
            },
            {
              key: 'rituals',
              kind: 'spell',
              choose: 1,
              countBasis: 'proficiency',
              ritualOnly: true,
              minSpellLevel: 1,
              maxSpellLevel: 1,
              pool: 'any_class',
            },
          ],
        },
      ],
    };

    await importPack(port, pack);
    const exported = JSON.parse(await exportPack(port, 'feat-pack'));

    expect(exported.feats[0].choices).toEqual(pack.feats[0].choices);
  });

  it('round-trips the hit point bonus an effect gives for each level', async () => {
    const pack = {
      format: 'ember-codex.pack',
      formatVersion: 1,
      source: {
        key: 'hp-pack',
        name: 'HP Pack',
        version: '1',
        locale: 'en',
        license: null,
        attribution: null,
      },
      feats: [
        {
          key: 'hardy',
          name: 'Hardy',
          description: 'More hit points.',
          category: 'general',
          effects: [{ key: 'hardy-hp', name: 'Hardy', baseValue: 0, hpMaxPerLevel: 2 }],
        },
      ],
    };

    await importPack(port, pack);
    const exported = JSON.parse(await exportPack(port, 'hp-pack'));

    expect(exported.feats[0].effects[0].hpMaxPerLevel).toBe(2);
  });

  it('keeps a subclass attached to a class another pack declares', async () => {    await port.exec(`
      INSERT INTO source (slug, name, version) VALUES ('other', 'Other', '1');
      INSERT INTO class (source_id, slug, name, hit_die, casting_progression)
      VALUES ((SELECT id FROM source WHERE slug = 'other'), 'fighter', 'Other Fighter', 10, 'none');
      INSERT INTO subclass (source_id, slug, class_id, name, unlock_level)
      VALUES ((SELECT id FROM source WHERE slug = 'my-homebrew'), 'other-champion',
              (SELECT id FROM class WHERE slug = 'fighter'
                AND source_id = (SELECT id FROM source WHERE slug = 'other')),
              'Other Champion', 3);
    `);

    const exported = await exportPack(port, 'my-homebrew');
    expect(JSON.parse(exported).subclasses).toEqual([
      { key: 'other-champion', name: 'Other Champion', unlockLevel: 3, class: 'other/fighter' },
    ]);

    await port.run("DELETE FROM subclass WHERE slug = 'other-champion'");
    await importPack(port, JSON.parse(exported), { mode: 'replace' });
    const row = await port.get<{ class_slug: string; owner: string }>(
      `SELECT c.slug AS class_slug, co.slug AS owner
         FROM subclass s
         JOIN class c ON c.id = s.class_id
         JOIN source co ON co.id = c.source_id
        WHERE s.slug = 'other-champion'`,
    );
    expect(row).toEqual({ class_slug: 'fighter', owner: 'other' });
  });
});
