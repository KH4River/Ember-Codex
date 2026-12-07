import { openDatabase } from '../db/openDatabase';
import { NodeSqlitePort } from '../testing/node-sqlite.port';
import { SRD_SQL, packFixture } from '../testing/pack-fixture';

import { importPack } from './importPack';
import { importTranslation } from './translation';

/** A translation file changes only the text of an installed pack's rows, so
 *  every reference survives. A row the pack does not have is reported, never
 *  invented; a field the table does not have refuses the file. */
describe('importing a translation file', () => {
  let port: NodeSqlitePort;

  const aTranslation = (entries: Record<string, unknown>, source = 'my-homebrew') =>
    JSON.stringify({
      format: 'ember-codex.translation',
      formatVersion: 1,
      source,
      locale: 'es',
      entries,
    });

  const nameOf = async (table: string, slug: string): Promise<string | undefined> =>
    (
      await port.get<{ name: string }>(`SELECT name FROM "${table}" WHERE slug = ?`, [slug])
    )?.name;

  beforeEach(async () => {
    port = new NodeSqlitePort();
    await openDatabase(port);
    await port.exec(SRD_SQL);
    expect((await importPack(port, packFixture)).sourceSlug).toBe('my-homebrew');
  });

  afterEach(async () => {
    await port.close();
  });

  it('rewrites the named rows and reports the entries it found', async () => {
    const result = await importTranslation(
      port,
      aTranslation({
        'skill/skyriding': { name: 'Cabalgar por el cielo' },
        'tool/smiths-tools': { name: 'Herramientas de herrero' },
        'spell/guiding-bolt': { name: 'Descarga guía' },
      }),
    );

    expect(result).toMatchObject({
      status: 'ok',
      report: { source: 'my-homebrew', locale: 'es', translated: 3, missing: [] },
    });
    expect(await nameOf('skill', 'skyriding')).toBe('Cabalgar por el cielo');
    expect(await nameOf('tool', 'smiths-tools')).toBe('Herramientas de herrero');
    expect(await nameOf('spell', 'guiding-bolt')).toBe('Descarga guía');
  });

  it('rewrites a spell stat line by its table column name', async () => {
    const result = await importTranslation(
      port,
      aTranslation({
        'spell/guiding-bolt': {
          casting_time: 'Acción',
          spell_range: '36 m',
          duration: '1 asalto',
        },
      }),
    );

    expect(result).toMatchObject({
      status: 'ok',
      report: { translated: 1, missing: [] },
    });
    expect(
      await port.get<{ castingTime: string; spellRange: string; duration: string }>(
        'SELECT casting_time AS castingTime, spell_range AS spellRange, duration FROM spell WHERE slug = ?',
        ['guiding-bolt'],
      ),
    ).toEqual({ castingTime: 'Acción', spellRange: '36 m', duration: '1 asalto' });
  });

  it('reports a slug the pack does not own instead of touching another pack', async () => {
    const result = await importTranslation(
      port,
      aTranslation({
        'spell/fireball': { name: 'Bola de fuego' },
        'skill/skyriding': { name: 'Cabalgar por el cielo' },
      }),
    );

    expect(result).toMatchObject({
      status: 'ok',
      report: { translated: 1, missing: ['spell/fireball'] },
    });
    expect(await nameOf('spell', 'fireball')).toBe('Fireball');
  });

  it('refuses a field the table does not have, and changes nothing', async () => {
    const result = await importTranslation(
      port,
      aTranslation({
        'skill/skyriding': { name: 'Cabalgar por el cielo', descripton: 'typo' },
      }),
    );

    expect(result.status).toBe('invalid');
    if (result.status !== 'invalid') return;
    expect(result.problems[0]).toContain('descripton');
    expect(await nameOf('skill', 'skyriding')).toBe('Skyriding');
  });

  it('refuses a pack that is not installed', async () => {
    const result = await importTranslation(
      port,
      aTranslation({ 'skill/skyriding': { name: 'x' } }, 'no-such-pack'),
    );

    expect(result.status).toBe('invalid');
    if (result.status !== 'invalid') return;
    expect(result.problems[0]).toContain('no-such-pack');
  });

  it('refuses a file that is not a translation', async () => {
    const result = await importTranslation(port, '{"format":"ember-codex.pack"}');

    expect(result.status).toBe('invalid');
    if (result.status !== 'invalid') return;
    expect(result.problems[0]).toContain('not an Ember Codex translation');
  });

  it('writes description where the table has one', async () => {
    const result = await importTranslation(
      port,
      aTranslation({
        'spell/guiding-bolt': { description: 'Un destello de luz guía.' },
      }),
    );

    expect(result.status).toBe('ok');
    expect(
      (
        await port.get<{ description: string }>(
          'SELECT description FROM spell WHERE slug = ?',
          ['guiding-bolt'],
        )
      )?.description,
    ).toBe('Un destello de luz guía.');
  });
});
