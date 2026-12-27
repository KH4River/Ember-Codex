import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import { listPackEntries } from '../db/repositories/authoring';
import { getPack } from '../db/repositories/sources';
import { saveCharacter } from '../characters/saveCharacter';
import type { SaveEntryRequest } from '../models/Authoring';
import type { PackFeature, PackItem, PackSpell, PackSubclassEntry } from '../models/ContentPack';
import { characterFixture } from '../testing/character-fixture';
import { packFixture, SRD_SQL } from '../testing/pack-fixture';
import { NodeSqlitePort } from '../testing/node-sqlite.port';
import { newKey } from './copyEntry';
import { importPack } from './importPack';
import { createPack, deletePackEntry, editPack, loadPackEntry, savePackEntry } from './ownPacks';

const HOMEBREW = 'my-homebrew';

const details = { name: 'Mi campaña', version: '', license: null, attribution: null };

const feature = (name: string): PackFeature => ({
  key: newKey(),
  name,
  description: `${name} text.`,
  level: 3,
});

const item = (name: string): PackItem => ({
  key: newKey(),
  name,
  weight: 1,
  costCp: 0,
  requiresAttunement: false,
});

const spell = (name: string, classes: string[]): PackSpell => ({
  key: newKey(),
  name,
  spellLevel: 1,
  classes,
  school: 'evocation',
  castingTime: 'Action',
  spellRange: '60 feet',
  duration: 'Instantaneous',
  concentration: false,
  ritual: false,
  verbal: true,
  somatic: false,
  material: false,
  materialCostCp: 0,
});

describe('own packs', () => {
  let port: NodeSqlitePort;

  beforeEach(async () => {
    port = new NodeSqlitePort();
    await port.open();
    await runMigrations(port, MIGRATIONS);
    await port.exec(SRD_SQL);
    await importPack(port, packFixture);
  });

  afterEach(() => port.close());

  async function save(request: SaveEntryRequest): Promise<string> {
    const result = await savePackEntry(port, request, 'en');
    if (!result.ok) throw new Error(result.problems.join('; '));
    return result.ref;
  }

  async function newPack(name = 'Mi campaña'): Promise<string> {
    const result = await createPack(port, { ...details, name }, 'en');
    if (!result.ok) throw new Error(result.problems.join('; '));
    return result.slug;
  }

  const names = async (pack: string) =>
    (await listPackEntries(port)).filter((each) => each.pack === pack).map((each) => each.name);

  it('makes a pack whose key comes from its name, and a free one for a second', async () => {
    expect(await newPack()).toBe('mi-campana');
    expect(await newPack()).toBe('mi-campana-2');

    expect(await getPack(port, 'mi-campana')).toMatchObject({
      name: 'Mi campaña',
      version: '1',
      isOwn: true,
    });
    expect(await getPack(port, HOMEBREW)).toMatchObject({ isOwn: false });
  });

  it('refuses a pack with no name, or a licence nobody is credited for', async () => {
    const result = await createPack(port, { ...details, name: ' ', license: 'CC-BY-4.0' }, 'en');

    expect(result).toEqual({
      ok: false,
      problems: ['The pack needs a name.', 'A licence needs a credit saying who made the content.'],
    });
  });

  it('changes the details of an own pack only', async () => {
    const slug = await newPack();

    expect(await editPack(port, slug, { ...details, name: 'Renamed' })).toEqual({ ok: true, slug });
    expect((await getPack(port, slug))?.name).toBe('Renamed');
    expect((await editPack(port, HOMEBREW, details)).ok).toBe(false);
  });

  it('saves an entry into a pack made with it', async () => {
    const ref = await save({ target: { newPack: details }, kind: 'item', entry: item(' Lamp ') });

    expect(ref.startsWith('mi-campana/')).toBe(true);
    expect((await getPack(port, 'mi-campana'))?.isOwn).toBe(true);
    expect(await names('mi-campana')).toEqual(['Lamp']);
  });

  it('makes no pack when the entry is refused', async () => {
    const broken = spell('Bolt', ['nowhere/wizard']);
    const result = await savePackEntry(
      port,
      { target: { newPack: details }, kind: 'spell', entry: broken },
      'en',
    );

    expect(result.ok).toBe(false);
    expect(await getPack(port, 'mi-campana')).toBeUndefined();
  });

  it('edits an entry in place and leaves the others alone', async () => {
    const pack = await newPack();
    const lamp = item('Lamp');
    await save({ target: { pack }, kind: 'item', entry: lamp });
    await save({ target: { pack }, kind: 'item', entry: item('Rope') });
    const idOf = (key: string) =>
      port.get<{ id: number }>('SELECT id FROM item WHERE slug = ?', [key]);
    const before = await idOf(lamp.key);

    await save({ target: { pack }, kind: 'item', entry: { ...lamp, name: 'Bright lamp' } });

    expect(await names(pack)).toEqual(['Bright lamp', 'Rope']);
    expect(await idOf(lamp.key)).toEqual(before);
  });

  it('refuses to write into a pack that came from a file', async () => {
    const result = await savePackEntry(
      port,
      { target: { pack: HOMEBREW }, kind: 'item', entry: item('Lamp') },
      'en',
    );

    expect(result.ok).toBe(false);
  });

  it('keeps the classes of a spell, whichever pack declares the class', async () => {
    const pack = await newPack();
    const [imported] = packFixture.classes ?? [];
    const copy = await loadPackEntry(port, 'class', `${HOMEBREW}/${imported!.key}`, true);
    const own = await save({ target: { pack }, kind: 'class', entry: copy! });
    const classes = [own, `${HOMEBREW}/${imported!.key}`].sort();

    const bolt = await save({ target: { pack }, kind: 'spell', entry: spell('Bolt', classes) });
    expect((await loadPackEntry(port, 'spell', bolt, false))?.classes?.slice().sort()).toEqual(
      classes,
    );

    const less = { ...(await loadPackEntry(port, 'spell', bolt, false))!, classes: [] };
    await save({ target: { pack }, kind: 'spell', entry: less });
    expect((await loadPackEntry(port, 'spell', bolt, false))?.classes ?? []).toEqual([]);
  });

  it('keeps a subclass when its class in the same pack is edited', async () => {
    const pack = await newPack();
    const [imported] = packFixture.classes ?? [];
    const copy = (await loadPackEntry(port, 'class', `${HOMEBREW}/${imported!.key}`, true))!;
    const owner = await save({ target: { pack }, kind: 'class', entry: copy });
    const order: PackSubclassEntry = {
      key: newKey(),
      name: 'Order',
      class: owner,
      unlockLevel: 3,
      features: [feature('Oath')],
    };
    const ref = await save({ target: { pack }, kind: 'subclass', entry: order });

    await save({ target: { pack }, kind: 'class', entry: { ...copy, name: 'Renamed' } });

    expect(await loadPackEntry(port, 'subclass', ref, false)).toMatchObject({
      name: 'Order',
      class: owner,
      features: [{ name: 'Oath' }],
    });
    const refused = await deletePackEntry(port, 'class', owner);
    expect(refused.ok).toBe(false);
  });

  it('deletes an entry nobody uses', async () => {
    const pack = await newPack();
    const ref = await save({ target: { pack }, kind: 'item', entry: item('Lamp') });

    expect(await deletePackEntry(port, 'item', ref)).toEqual({ ok: true });
    expect(await names(pack)).toEqual([]);
  });

  it('names the character that keeps an entry from being deleted', async () => {
    const pack = await newPack();
    const ref = await save({ target: { pack }, kind: 'item', entry: item('Lamp') });
    await saveCharacter(port, {
      ...characterFixture,
      items: [{ ...characterFixture.items[0]!, item: ref }],
    });

    expect(await deletePackEntry(port, 'item', ref)).toEqual({
      ok: false,
      problems: [`${characterFixture.name} uses "Lamp". Remove it from the character first.`],
    });
    expect(await names(pack)).toEqual(['Lamp']);
  });

  it('names the other pack that keeps an entry from being deleted', async () => {
    const arrow = await save({
      target: { pack: await newPack('First') },
      kind: 'item',
      entry: { ...item('Arrow'), ammunition: true },
    });
    const bow = item('Bow');
    bow.weapon = {
      category: 'simple_ranged',
      damageDice: '1d6',
      damageType: 'piercing',
      ammunition: arrow,
      properties: ['ammunition'],
    };
    await save({ target: { pack: await newPack('Second') }, kind: 'item', entry: bow });

    expect(await deletePackEntry(port, 'item', arrow)).toEqual({
      ok: false,
      problems: ['Your pack "Second" uses "Arrow". Change that first.'],
    });
  });
});
