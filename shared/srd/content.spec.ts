import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import {
  getSpeciesDetail,
  listClassOptions,
  listClasses,
  listCreationContent,
} from '../db/repositories/creation-choices';
import type { ClassChoice, FeatureDetail } from '../models/Character';
import { NodeSqlitePort } from '../testing/node-sqlite.port';
import { ensureSrdContent } from './ensureSrdContent';

/** The shipped pack is generated, so this file is the guard that a
 *  regeneration cannot quietly drop a collection the creation steps read. */
describe('the SRD pack the app ships', () => {
  let port: NodeSqlitePort;
  let classes: ClassChoice[];

  beforeEach(async () => {
    port = new NodeSqlitePort();
    await port.open();
    await runMigrations(port, MIGRATIONS);
    await ensureSrdContent(port);
    classes = await listClasses(port);
  });

  afterEach(async () => {
    await port.close();
  });

  const classChoice = (slug: string): ClassChoice => {
    const found = classes.find((entry) => entry.ref === `srd-5.2.1/${slug}`);
    if (found === undefined) throw new Error(`no SRD class ${slug}`);
    return found;
  };

  const feature = (features: readonly FeatureDetail[], name: string): FeatureDetail => {
    const found = features.find((entry) => entry.name === name);
    if (found === undefined) throw new Error(`no feature ${name}`);
    return found;
  };

  const optionCount = (features: readonly FeatureDetail[], name: string): number => {
    const choice = feature(features, name).choices?.[0];
    if (choice === undefined) throw new Error(`${name} declares no choice`);
    return choice.options.length;
  };

  it('keeps the species trait pools', async () => {
    const human = await getSpeciesDetail(port, 'srd-5.2.1/human');
    const elf = await getSpeciesDetail(port, 'srd-5.2.1/elf');
    if (human === null || elf === null) throw new Error('a species is missing');

    expect(optionCount(human.features, 'Skillful')).toBe(18);
    expect(optionCount(human.features, 'Versatile')).toBe(4);
    expect(optionCount(elf.features, 'Keen Senses')).toBe(3);
  });

  it('keeps both orders at two children and Rogue Expertise at 2/4', () => {
    const cleric = classChoice('cleric');
    const druid = classChoice('druid');
    const rogue = classChoice('rogue');

    expect(optionCount(cleric.features ?? [], 'Divine Order')).toBe(2);
    expect(optionCount(druid.features ?? [], 'Primal Order')).toBe(2);
    expect(optionCount(rogue.features ?? [], 'Expertise')).toBe(0);

    const expertise = feature(rogue.features ?? [], 'Expertise').choices?.[0];
    expect(expertise?.counts).toEqual([
      { level: 1, count: 2 },
      { level: 6, count: 4 },
    ]);
  });

  it("lets Thieves' Cant name one language", () => {
    const rogue = classChoice('rogue');

    expect(optionCount(rogue.features ?? [], "Thieves' Cant")).toBe(1);
  });

  it('keeps the prepared totals flat and the Wizard book growing', () => {
    const prepared = (slug: string, level: number): number =>
      classChoice(slug).preparedCounts.find((row) => row.level === level)
        ?.maxPrepared ?? -1;

    expect(prepared('cleric', 1)).toBe(4);
    expect(prepared('wizard', 1)).toBe(4);
    expect(prepared('bard', 1)).toBe(4);
    expect(prepared('sorcerer', 1)).toBe(2);
    expect(prepared('wizard', 2)).toBe(5);

    const spellcasting = feature(classChoice('wizard').features ?? [], 'Spellcasting');
    const book = spellcasting.choices?.[0];
    expect(book?.counts?.find((row) => row.level === 1)?.count).toBe(6);
    expect(book?.counts?.find((row) => row.level === 2)?.count).toBe(8);
  });

  it('ships the class and background packages', async () => {
    const content = await listCreationContent(port);

    expect(
      content.startingEquipment.filter((entry) => entry.ownerKind === 'class'),
    ).toHaveLength(25);
    expect(
      content.startingEquipment.filter((entry) => entry.ownerKind === 'background'),
    ).toHaveLength(8);
  });

  it('offers the Warlock the invocation list the SRD prints', async () => {
    const options = await listClassOptions(port, 'srd-5.2.1/warlock');

    expect(options.invocations ?? []).toHaveLength(28);
  });

  it('stores the uses the SRD tables print, not a manual number', async () => {
    const levels = await port.all<{
      slug: string;
      level: number;
      max: number;
    }>(
      `SELECT r.slug AS slug, m.class_level AS level, m.max_uses AS max
         FROM resource_max_by_level m
         JOIN resource r ON r.id = m.resource_id
        ORDER BY r.slug, m.class_level`,
    );
    const rowsFor = (slug: string): number[][] =>
      levels
        .filter((entry) => entry.slug === slug)
        .map((entry) => [entry.level, entry.max]);

    expect(rowsFor('second-wind')).toEqual([
      [1, 2],
      [4, 3],
      [10, 4],
    ]);
    expect(rowsFor('rage')).toEqual([
      [1, 2],
      [3, 3],
      [6, 4],
      [12, 5],
      [17, 6],
    ]);
    expect(rowsFor('channel-divinity')).toEqual([
      [2, 2],
      [6, 3],
      [18, 4],
    ]);
    expect(rowsFor('wild-shape')).toEqual([
      [2, 2],
      [6, 3],
      [17, 4],
    ]);
    expect(rowsFor('action-surge')).toEqual([
      [2, 1],
      [17, 2],
    ]);

    const bard = await port.get<{ max_minimum: number | null }>(
      "SELECT max_minimum FROM resource WHERE slug = 'bardic-inspiration'",
    );
    expect(bard?.max_minimum).toBe(1);
  });

  it('keeps the prepared-spell change cadence in the class text', () => {
    const cleric = feature(classChoice('cleric').features ?? [], 'Spellcasting');

    expect(cleric.description).toContain('Long Rest');
    expect(cleric.description.toLowerCase()).toContain('change');
  });
});
