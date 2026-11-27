import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import { listCharacters, loadCharacter } from '../db/repositories/characters';
import {
  listClasses,
  listCreationContent,
  listOrigins,
} from '../db/repositories/creation-choices';
import { listPacks } from '../db/repositories/sources';
import type { Character } from '../models/Character';
import { characterFixture } from '../testing/character-fixture';
import { NodeSqlitePort } from '../testing/node-sqlite.port';
import { saveCharacter } from '../characters/saveCharacter';

import { ensureSrdContent } from './ensureSrdContent';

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

  it('imports the generated 5.2.1 pack once', async () => {
    await ensureSrdContent(port);
    await ensureSrdContent(port);

    expect(await listPacks(port)).toHaveLength(1);
    expect((await listPacks(port))[0]).toMatchObject({
      slug: 'srd-5.2.1',
      name: 'System Reference Document 5.2.1',
      version: '5.2.1',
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
        ...detail.skills.map((entry) => ({ skill: entry.ref, proficient: true })),
        ...(fighter.skillChoice?.from ?? [])
          .filter((entry) => !detail.skills.some((granted) => granted.ref === entry.ref))
          .slice(0, fighter.skillChoice?.choose ?? 0)
          .map((entry) => ({ skill: entry.ref, proficient: true })),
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
