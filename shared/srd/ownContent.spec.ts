import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getSpeciesDetail, listClasses, listOrigins } from '../db/repositories/creation-choices';
import type { ContentEntries, ContentKind } from '../models/Authoring';
import type { ClassChoice, FeatureChoiceDetail } from '../models/Character';
import { newKey } from '../packs/copyEntry';
import { createPack, savePackEntry } from '../packs/ownPacks';
import { openSrd } from '../testing/srdCharacters';

/** What the player writes has to be there to pick beside the SRD's. */
describe('own content in character creation', () => {
  let world: Awaited<ReturnType<typeof openSrd>>;
  let pack: string;
  let classes: ClassChoice[];

  async function add<K extends ContentKind>(kind: K, entry: Omit<ContentEntries[K], 'key'>) {
    const made = { key: newKey(), ...entry } as ContentEntries[K];
    const result = await savePackEntry(world.port, { target: { pack }, kind, entry: made }, 'en');
    if (!result.ok) throw new Error(result.problems.join());
  }

  beforeAll(async () => {
    world = await openSrd();
    const details = { name: 'Mine', version: '1', license: null, attribution: null };
    const made = await createPack(world.port, details, 'en');
    if (!made.ok) throw new Error(made.problems.join());
    pack = made.slug;
    await add('invocation', { name: 'My Invocation', description: 'Text.' });
    await add('metamagic', { name: 'My Metamagic', cost: 1 });
    await add('feat', { name: 'My Style', description: 'Text.', category: 'fighting_style' });
    await add('feat', { name: 'My Origin', description: 'Text.', category: 'origin' });
    await add('subclass', { name: 'My Path', class: 'srd-5.2.1/barbarian', unlockLevel: 3 });
    await add('background', { name: 'My Past', abilities: ['STR', 'DEX', 'CON'] });
    await add('species', { name: 'My People', size: 'medium', speed: 30 });
    classes = await listClasses(world.port);
  }, 60_000);

  afterAll(() => world.port.close());

  /** The names every choice of a kind offers, anywhere in the content. */
  function offered(kind: FeatureChoiceDetail['kind'], content: unknown = classes): string[] {
    const names: string[] = [];
    const visit = (value: unknown): void => {
      if (typeof value !== 'object' || value === null) return;
      const choice = value as Partial<FeatureChoiceDetail>;
      if (choice.kind === kind && Array.isArray(choice.options)) {
        names.push(...choice.options.map(({ name }) => name));
      }
      Object.values(value).forEach(visit);
    };
    visit(content);
    return names;
  }

  it('offers an own invocation, metamagic and fighting style', () => {
    expect(offered('invocation')).toContain('My Invocation');
    expect(offered('metamagic')).toContain('My Metamagic');
    expect(offered('fighting_style')).toContain('My Style');
  });

  it('offers an own subclass, background and species', async () => {
    const origins = JSON.stringify(await listOrigins(world.port));

    expect(JSON.stringify(classes)).toContain('My Path');
    expect(origins).toContain('My Past');
    expect(origins).toContain('My People');
  });

  it('offers an own Origin feat where a species gives any of them', async () => {
    const human = await getSpeciesDetail(world.port, 'srd-5.2.1/human');

    expect(offered('origin_feat', human)).toContain('My Origin');
    expect(offered('origin_feat', human)).not.toContain('My Style');
  });
});
