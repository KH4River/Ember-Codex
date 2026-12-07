import { openDatabase } from '../db/openDatabase';
import { listPremades } from '../db/repositories/creation-choices';
import { readSourceLocale } from '../db/repositories/sources';
import { NodeSqlitePort } from '../testing/node-sqlite.port';

import { applyContentLanguage } from './contentLanguage';

/** Switching the interface language replaces the bundled SRD with the matching
 *  edition. The English pack is re-imported first, so switching back leaves no
 *  Spanish text behind. */
describe('the bundled SRD language', () => {
  let port: NodeSqlitePort;

  const spellName = async (slug: string): Promise<string | undefined> =>
    (await port.get<{ name: string }>('SELECT name FROM spell WHERE slug = ?', [slug]))?.name;

  const spellStats = async (slug: string) =>
    port.get<{ castingTime: string; spellRange: string; duration: string }>(
      'SELECT casting_time AS castingTime, spell_range AS spellRange, duration FROM spell WHERE slug = ?',
      [slug],
    );

  const sourceName = async (slug: string): Promise<string | undefined> =>
    (await port.get<{ name: string }>('SELECT name FROM source WHERE slug = ?', [slug]))?.name;

  const premadeNames = async (): Promise<string[]> =>
    (await listPremades(port)).map((premade) => premade.name);

  const resourceName = async (slug: string): Promise<string | undefined> =>
    (await port.get<{ name: string }>('SELECT name FROM resource WHERE slug = ?', [slug]))?.name;

  const packageName = async (slug: string): Promise<string | undefined> =>
    (
      await port.get<{ name: string }>(
        'SELECT name FROM starting_equipment_option WHERE slug = ?',
        [slug],
      )
    )?.name;

  const effectName = async (slug: string): Promise<string | undefined> =>
    (await port.get<{ name: string }>('SELECT name FROM effect WHERE slug = ?', [slug]))?.name;

  beforeEach(async () => {
    port = new NodeSqlitePort();
    await openDatabase(port);
  });

  afterEach(async () => {
    await port.close();
  });

  it('installs the English edition and records it', async () => {
    expect(await applyContentLanguage(port, 'en')).toEqual({
      status: 'switched',
      locale: 'en',
    });
    expect(await spellName('fireball')).toBe('Fireball');
    expect(await readSourceLocale(port, 'srd-5.2.1')).toBe('en');
  });

  it('replaces the rows with the Spanish edition and back', async () => {
    await applyContentLanguage(port, 'en');

    expect(await applyContentLanguage(port, 'es')).toEqual({
      status: 'switched',
      locale: 'es',
    });
    expect(await spellName('fireball')).toBe('Bola de fuego');
    expect(await spellName('confusion')).toBe('Confusión');
    expect(await spellStats('fireball')).toMatchObject({
      castingTime: 'Acción',
      spellRange: '45 m',
      duration: 'Instantáneo',
    });
    expect(await readSourceLocale(port, 'srd-5.2.1')).toBe('es');
    expect(await readSourceLocale(port, 'ember-starters')).toBe('es');
    expect(await sourceName('srd-5.2.1')).toBe('Documento de referencia del sistema 5.2.1');
    expect(await resourceName('rage')).toBe('Furia');
    expect(await packageName('barbarian-package-1')).toBe('Paquete 1a');
    expect(
      await effectName('elven-lineage-wood-elf-wood-elf-speed-increase-speed'),
    ).toBe('Elfo de los bosques: aumento de velocidad (Velocidad)');
    expect(await premadeNames()).toContain('Lia Belladona');

    expect(await applyContentLanguage(port, 'en')).toEqual({
      status: 'switched',
      locale: 'en',
    });
    expect(await spellName('fireball')).toBe('Fireball');
    expect(await spellName('confusion')).toBe('Confusion');
    expect(await spellStats('fireball')).toMatchObject({
      castingTime: 'Action',
      spellRange: '150 feet',
      duration: 'Instantaneous',
    });
    expect(await readSourceLocale(port, 'ember-starters')).toBe('en');
    expect(await sourceName('srd-5.2.1')).toBe('System Reference Document 5.2.1');
    expect(await resourceName('rage')).toBe('Rage');
    expect(await packageName('barbarian-package-1')).toBe('Package 1a');
    expect(await premadeNames()).toContain('Lia Nightshade');
  });

  it('does nothing when the edition already matches', async () => {
    await applyContentLanguage(port, 'en');

    expect(await applyContentLanguage(port, 'en')).toEqual({
      status: 'unchanged',
      locale: 'en',
    });
  });
});
