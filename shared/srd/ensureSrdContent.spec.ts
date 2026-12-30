import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import { listCharacters, loadCharacter } from '../db/repositories/characters';
import {
  listClasses,
  listCreationContent,
  listOrigins,
  listPremades,
} from '../db/repositories/creation-choices';
import { readSettings, writeSetting } from '../db/repositories/settings';
import { listPacks, readSourceLocale } from '../db/repositories/sources';
import type { Character } from '../models/Character';
import type { ImportProgress } from '../packs/importPack';
import { characterFixture } from '../testing/character-fixture';
import { NodeSqlitePort } from '../testing/node-sqlite.port';
import { saveCharacter } from '../characters/saveCharacter';

import { ensureSrdContent, isUnseeded } from './ensureSrdContent';

/** The generated pack is content like any other: it must pass the importer,
 *  and it must be enough for a character to be created. */
describe('built-in SRD content', () => {
  let port: NodeSqlitePort;

  beforeEach(async () => {
    port = new NodeSqlitePort();
    await port.open();
    await runMigrations(port, MIGRATIONS);
  });

  afterEach(async () => {
    await port.close();
  });

  it('counts as unseeded only before the first seed', async () => {
    expect(await isUnseeded(port)).toBe(true);
    await ensureSrdContent(port);
    expect(await isUnseeded(port)).toBe(false);
  });

  it('imports the generated 5.2.1 pack and the starters once', async () => {
    await ensureSrdContent(port);
    await ensureSrdContent(port);

    const packs = await listPacks(port);
    expect(packs).toHaveLength(3); // the two bundled packs and the custom pack
    expect(packs.find((entry) => entry.slug === 'srd-5.2.1')).toMatchObject({
      slug: 'srd-5.2.1',
      name: 'System Reference Document 5.2.1',
      version: '5.2.1',
    });
    expect(packs.find((entry) => entry.slug === 'ember-starters')).toMatchObject({
      slug: 'ember-starters',
      name: 'Ember Codex Starters',
    });
  });

  it('fills the round count of a spell an older import wrote without one', async () => {
    await ensureSrdContent(port);
    await port.run('UPDATE spell SET duration_rounds = NULL');

    await ensureSrdContent(port);

    const row = await port.get<{ duration_rounds: number | null }>(
      "SELECT duration_rounds FROM spell WHERE slug = 'bless'",
    );
    expect(row?.duration_rounds).toBe(10);
  });

  it('re-imports the SRD when the bundled content hash changes', async () => {
    await ensureSrdContent(port);
    await port.run(
      "UPDATE app_setting SET value = 'old' WHERE setting_key = 'srd_content_hash'",
    );

    await ensureSrdContent(port);

    const stored = await port.get<{ value: string }>(
      "SELECT value FROM app_setting WHERE setting_key = 'srd_content_hash'",
    );
    expect(stored?.value).not.toBe('old');
    const monk = await port.get<{ n: number }>(
      "SELECT COUNT(*) AS n FROM effect WHERE slug = 'monk-unarmored-defense'",
    );
    expect(monk?.n).toBe(1);
  });

  it('gives an already seeded database the ability each tool uses', async () => {
    await ensureSrdContent(port);
    // An install from before tools had abilities, with the older bundle hash.
    await port.run('UPDATE tool SET ability_id = NULL');
    await port.run(
      "UPDATE app_setting SET value = 'old' WHERE setting_key = 'srd_content_hash'",
    );

    await ensureSrdContent(port);

    const without = await port.get<{ n: number }>(
      'SELECT COUNT(*) AS n FROM tool WHERE ability_id IS NULL',
    );
    expect(without?.n).toBe(0);
  });

  it('finishes the first-launch bar at 100 when the language pass has nothing to do', async () => {
    const frames: ImportProgress[] = [];
    await ensureSrdContent(port, undefined, (progress) => frames.push(progress));

    expect(frames.length).toBeGreaterThan(0);
    expect(frames.at(-1)).toMatchObject({ phase: 'Finishing', percent: 100 });
  });

  it('reports nothing on a launch that has nothing to seed', async () => {
    await ensureSrdContent(port);
    const frames: ImportProgress[] = [];
    await ensureSrdContent(port, undefined, (progress) => frames.push(progress));

    expect(frames).toEqual([]);
  });

  it('seeds both bundled packs in the stored Spanish edition', async () => {
    await writeSetting(port, 'ui_locale', 'es');

    await ensureSrdContent(port);

    const packs = await listPacks(port);
    expect(packs.find((entry) => entry.slug === 'srd-5.2.1')).toMatchObject({
      name: 'Documento de referencia del sistema 5.2.1',
      locale: 'es',
    });
    expect(packs.find((entry) => entry.slug === 'ember-starters')).toMatchObject({
      name: 'Iniciados de Ember Codex',
      locale: 'es',
    });
    expect((await listPremades(port)).map((entry) => entry.name)).toContain('Lia Belladona');
  });

  it('seeds the renderer language instead of the database default', async () => {
    // The migration seeds `ui_locale = 'en'`, but the renderer knows the
    // device's language before the first frame. Seeding English would make the
    // language pass replace both packs after boot; on a slow phone that is the
    // window where packs look empty and no character can be made.
    await ensureSrdContent(port, 'es');

    expect((await readSettings(port)).uiLocale).toBe('es');
    expect(await readSourceLocale(port, 'srd-5.2.1')).toBe('es');
    expect(await readSourceLocale(port, 'ember-starters')).toBe('es');
  });

  it('imports nothing after a first launch in the renderer language', async () => {
    await ensureSrdContent(port, 'es');
    const frames: ImportProgress[] = [];

    await ensureSrdContent(port, 'es', (progress) => frames.push(progress));

    expect(frames).toEqual([]);
  });

  it('re-imports the renderer edition when the bundled content hash changes', async () => {
    await ensureSrdContent(port, 'es');
    await port.run(
      "UPDATE app_setting SET value = 'old' WHERE setting_key = 'srd_content_hash'",
    );

    await ensureSrdContent(port, 'es');

    expect(await readSourceLocale(port, 'srd-5.2.1')).toBe('es');
    expect(await readSourceLocale(port, 'ember-starters')).toBe('es');
    const classes = await port.get<{ n: number }>('SELECT COUNT(*) AS n FROM class');
    expect(classes?.n).toBe(12);
  });

  it('offers the starter premades against the bundled SRD', async () => {
    await ensureSrdContent(port);

    const premades = await listPremades(port);

    expect(premades.map((entry) => entry.name)).toEqual([
      'Bran Ironhand',
      'Lia Nightshade',
      'Torgga Stonefoot',
    ]);
    expect(premades.find((entry) => entry.name === 'Lia Nightshade')).toMatchObject({
      class: 'srd-5.2.1/rogue',
      species: 'srd-5.2.1/elf',
      variant: 'srd-5.2.1/elven-lineage-high-elf',
      background: 'srd-5.2.1/criminal',
    });
  });

  it('replaces the previous seed when the proficiency tables are empty', async () => {
    await ensureSrdContent(port);
    await port.run('DELETE FROM class_skill_choice');

    await ensureSrdContent(port);

    const row = await port.get<{ n: number }>('SELECT COUNT(*) AS n FROM class_skill_choice');
    expect(row?.n).toBeGreaterThan(0);
  });

  it('offers species, backgrounds and all twelve classes', async () => {
    await ensureSrdContent(port);

    const origins = await listOrigins(port);
    const classes = await listClasses(port);

    expect(origins.species).toHaveLength(9);
    expect(origins.backgrounds).toHaveLength(4);
    expect(classes).toHaveLength(12);
    expect(classes.map((entry) => entry.name)).toContain('Fighter');
    expect(classes.find((entry) => entry.name === 'Fighter')?.savingThrows).toEqual([
      'STR',
      'CON',
    ]);
  });

  it('leaves the character list empty', async () => {
    await ensureSrdContent(port);

    expect(await listCharacters(port)).toEqual([]);
  });

  it('saves a character built only from the built-in content', async () => {
    await ensureSrdContent(port);

    const origins = await listOrigins(port);
    const classes = await listClasses(port);
    const content = await listCreationContent(port);
    const species = origins.species.find((entry) => entry.name === 'Elf');
    const background = origins.backgrounds.find((entry) => entry.name === 'Acolyte');
    const fighter = classes.find((entry) => entry.name === 'Fighter');
    const detail = content.backgrounds.find((entry) => entry.ref === background?.ref);
    const uuid = '8b1f0000-0000-4000-8000-000000000002';

    if (species === undefined || background === undefined || fighter === undefined) {
      throw new Error('the generated pack is missing a core choice');
    }
    if (detail === undefined) throw new Error('the generated pack has no Acolyte detail');

    const character: Character = {
      ...characterFixture,
      uuid,
      name: 'Built from the SRD',
      species: species.ref,
      variant: null,
      background: background.ref,
      backgroundAsi: detail.abilities.map((ability) => ({ ability, bonus: 1 })),
      skills: [
        ...detail.skills.map((entry) => ({ skill: entry.ref, proficient: true, expertise: false })),
        ...(fighter.skillChoice?.from ?? [])
          .filter((entry) => !detail.skills.some((granted) => granted.ref === entry.ref))
          .slice(0, fighter.skillChoice?.choose ?? 0)
          .map((entry) => ({ skill: entry.ref, proficient: true, expertise: false })),
      ].sort((left, right) => left.skill.localeCompare(right.skill)),
      tools: detail.tools.map((entry) => ({ tool: entry.ref, proficient: true })),
      languages: [],
      classes: [{ class: fighter.ref, level: 1, subclass: null }],
      grantPicks: [],
      asiBonuses: [],
      originFeats: detail.originFeats.map((feat) => ({
        feat: feat.ref,
        origin: 'background',
      })),
      epicBoons: [],
      featureChoices: [],
      grantedSpells: [],
      spells: [],
      cantrips: [],
      items: [{ item: 'srd-5.2.1/longsword', quantity: 1, equipped: true, attuned: false }],
      conditions: [],
      effects: [],
      damageModifiers: [],
      spellSlotSpends: [],
    };

    await saveCharacter(port, character);

    expect(await loadCharacter(port, uuid)).toEqual(character);
  });
});
