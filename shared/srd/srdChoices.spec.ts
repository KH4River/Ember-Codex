import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  featureChoiceGroups,
  type ChoiceInputs,
} from '../characters/creationFeatureChoices';
import { classFeatureChoices, featFeatureChoices } from '../characters/creationPools';
import { spellSubclassFor, type CreationSources } from '../characters/creationSources';
import { emptyCharacter } from '../characters/emptyCharacter';
import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import {
  getSpeciesDetail,
  listClasses,
  listClassOptions,
  listCreationContent,
} from '../db/repositories/creation-choices';
import { translate, type MessageRef } from '../i18n/messages';
import { EN } from '../i18n/en';
import type { Character } from '../models/Character';
import { NodeSqlitePort } from '../testing/node-sqlite.port';
import { ensureSrdContent } from './ensureSrdContent';

const srd = (slug: string) => `srd-5.2.1/${slug}`;
const t = (message: MessageRef) => translate(EN, message);

/** What creation asks for the choices the shipped classes and feats open. */
describe('the SRD choices in creation', () => {
  let port: NodeSqlitePort;
  let sources: CreationSources;

  beforeAll(async () => {
    port = new NodeSqlitePort();
    await port.open();
    await runMigrations(port, MIGRATIONS);
    await ensureSrdContent(port);
    const classes = await listClasses(port);
    const classOptions = Object.fromEntries(
      await Promise.all(
        classes.map(async ({ ref }) => [ref, await listClassOptions(port, ref)] as const),
      ),
    );
    sources = {
      content: await listCreationContent(port),
      classes,
      classOptions,
      speciesDetail: await getSpeciesDetail(port, srd('dwarf')),
    };
  });

  afterAll(async () => {
    await port.close();
  });

  const member = (classSlug: string, level: number, subclass: string | null): Character => ({
    ...emptyCharacter('u'),
    species: srd('dwarf'),
    classes: [
      { class: srd(classSlug), level, subclass: subclass === null ? null : srd(subclass) },
    ],
  });

  const groupsOf = (inputs: ChoiceInputs) =>
    featureChoiceGroups(inputs, t).flatMap(({ feature, groups }) =>
      groups.map((entry) => ({ feature, ...entry })),
    );

  const group = (character: Character, feature: string, key: string) => {
    const inputs = classFeatureChoices(sources, character, character.classes[0]);
    const found = groupsOf(inputs).find(
      (entry) => entry.feature.ref === srd(feature) && entry.key === key,
    );
    return found;
  };

  const slugs = (rows: readonly { target: string }[]) =>
    rows.map((row) => row.target.split('/')[1]);

  it('offers the Champion another fighting style, without the one already held', () => {
    const champion = member('fighter', 7, 'champion');
    champion.grantPicks = [
      {
        class: srd('fighter'),
        level: 1,
        kind: 'fighting_style',
        slot: 1,
        feat: srd('defense'),
        item: null,
      } as unknown as Character['grantPicks'][number],
    ];

    const styles = group(champion, 'champion-additional-fighting-style', 'fighting-style');

    expect(styles?.expected).toBe(1);
    expect(slugs(styles?.rows ?? []).filter((slug) => slug !== 'defense')).toEqual([
      'archery',
      'great-weapon-fighting',
      'two-weapon-fighting',
    ]);
  });

  it('asks the College of Lore for three skills and two spells from three lists', () => {
    const bard = member('bard', 6, 'college-of-lore');
    const skills = group(bard, 'college-of-lore-bonus-proficiencies', 'skills');
    const spells = group(bard, 'college-of-lore-magical-discoveries', 'spells');
    const offered = slugs(spells?.rows ?? []);

    expect(skills?.expected).toBe(3);
    expect(skills?.rows).toHaveLength(18);
    expect(spells?.expected).toBe(2);
    expect(offered).toEqual(expect.arrayContaining(['fireball', 'druidcraft', 'spirit-guardians']));
    // A Bard of level 6 has no level 4 slots, and Eldritch Blast is a Warlock's.
    expect(offered).not.toContain('ice-storm');
    expect(offered).not.toContain('eldritch-blast');
  });

  it('lets the Evoker add Evocation spells, one more for each new slot level', () => {
    const at = (level: number, key: string) =>
      group(member('wizard', level, 'evoker'), 'evoker-evocation-savant', key);

    expect(at(3, 'savant')?.expected).toBe(2);
    expect(slugs(at(3, 'savant')?.rows ?? [])).toContain('scorching-ray');
    expect(slugs(at(3, 'savant')?.rows ?? [])).not.toContain('fireball');
    expect(slugs(at(3, 'savant')?.rows ?? [])).not.toContain('shield');
    expect(at(3, 'savant-slots')).toBeUndefined();
    expect(at(5, 'savant-slots')?.expected).toBe(1);
    expect(slugs(at(5, 'savant-slots')?.rows ?? [])).toContain('fireball');
    expect(at(17, 'savant-slots')?.expected).toBe(7);
  });

  it('offers only cantrips for the extra cantrip of a Magician', () => {
    const druid = member('druid', 5, null);
    druid.featureChoices = [
      {
        feature: srd('druid-primal-order'),
        choiceKey: 'order',
        pickNo: 1,
        payload: { feature: srd('druid-primal-order-magician') },
      },
    ];
    const offered = slugs(group(druid, 'druid-primal-order-magician', 'cantrip')?.rows ?? []);

    expect(offered).toContain('guidance');
    expect(offered).not.toContain('entangle');
  });

  it('grants a Circle of the Land Druid the spells of the chosen land alone', () => {
    const druid = member('druid', 5, 'circle-of-the-land');
    const granted = () =>
      spellSubclassFor(sources, druid, druid.classes[0])?.grantedSpells.map(({ name }) => name);
    expect(granted()).toEqual([]);

    druid.featureChoices = [
      {
        feature: srd('circle-of-the-land-circle-of-the-land-spells'),
        choiceKey: 'land',
        pickNo: 1,
        payload: { feature: srd('circle-land-polar') },
      },
    ];
    expect(granted()).toContain('Sleet Storm');
    expect(granted()).not.toContain('Fireball');
  });

  it('asks a Magic Initiate for spells of its own list', () => {
    const character = member('fighter', 1, null);
    character.originFeats = [{ feat: srd('magic-initiate-druid'), origin: 'background' }];
    const groups = groupsOf(featFeatureChoices(sources, character));

    expect(groups.map((entry) => [entry.key, entry.expected])).toEqual([
      ['cantrips', 2],
      ['casting-ability', 1],
      ['spell', 1],
    ]);
    expect(slugs(groups[0].rows)).toContain('shillelagh');
    expect(slugs(groups[0].rows)).not.toContain('fire-bolt');
    expect(slugs(groups[2].rows)).toContain('goodberry');
    expect(slugs(groups[2].rows)).not.toContain('barkskin');
  });

  it('offers Skilled every skill and tool', () => {
    const character = member('fighter', 1, null);
    character.originFeats = [{ feat: srd('skilled'), origin: 'background' }];
    const [skilled] = groupsOf(featFeatureChoices(sources, character));

    expect(skilled.expected).toBe(3);
    expect(skilled.rows).toHaveLength(18 + sources.content.tools.length);
  });

  it('has enough options for every choice each class and subclass opens', () => {
    const short = new Set<string>();
    for (const entry of sources.classes) {
      const slug = entry.ref.split('/')[1];
      for (const subclass of entry.subclasses) {
        const character = member(slug, 20, subclass.ref.split('/')[1]);
        const inputs = classFeatureChoices(sources, character, character.classes[0]);
        for (const { feature, key, expected, rows } of groupsOf(inputs)) {
          if (rows.length < expected) short.add(`${feature.ref.split('/')[1]} ${key}`);
        }
      }
    }

    // These pick from what the character has: proficient skills, or the book.
    expect([...short]).toEqual([
      'bard-expertise expertise',
      'ranger-deft-explorer expertise',
      'ranger-expertise expertise',
      'rogue-expertise expertise',
      'wizard-signature-spells signature',
      'wizard-spell-mastery mastery-1',
      'wizard-spell-mastery mastery-2',
    ]);
  });
});
