import { describe, expect, it } from 'vitest';

import { SRD_PACK_JSON } from './srdPack';
import { SRD_PACK_ES_JSON } from './srdPackEs';

/** A feature that limits its own uses must model them: a resource, or a free
 *  spell with a one-use pool. The SRD text is the source of the numbers, so a
 *  feature that names uses or a rest recovery and has neither is a gap. */

interface Modelled {
  resources?: { key: string; recovery?: { event: string; fromLevel?: number }[] }[];
  freeSpells?: { resource?: string }[];
  freeCastResource?: string;
  [field: string]: unknown;
}

interface Feature extends Modelled {
  key: string;
  description?: string;
}

interface Owner {
  key: string;
  features?: Feature[];
  subclasses?: Owner[];
  variants?: Owner[];
}

interface Pack {
  classes: Owner[];
  species: Owner[];
  feats?: Owner[];
  backgrounds?: Owner[];
}

const LIMITED_USE =
  /(regain|expended|once|number of times|times equal|uses?\b)[^.]{0,120}(Short|Long|Short or Long) Rest|(finish|finishing|after) a (Short|Long|Short or Long) Rest[^.]{0,80}(again|can't|cannot|regain)/i;

/** The features that name uses but are not a pool of uses, with the reason. */
const NOT_A_POOL = [
  // Slots model these; they only mention the Long Rest.
  'bard-spellcasting',
  'cleric-spellcasting',
  'druid-spellcasting',
  'paladin-spellcasting',
  'ranger-spellcasting',
  'sorcerer-spellcasting',
  'wizard-spellcasting',
  'warlock-pact-magic',
  // No use count: the damage rises with each repeat before a Long Rest.
  'evoker-overchannel',
  // The recovery is passive and the rest is a conversion.
  'druid-archdruid',
  // "2d4 Long Rests" has no format.
  'cleric-greater-divine-intervention',
  // Changes when Bardic Inspiration recovers; the pool carries the recovery.
  'bard-font-of-inspiration',
];

/** The features still to model, removed from this list as each one gets its
 *  resource. The test fails when the list and the pack disagree either way. */
const STILL_TO_MODEL = [
  'barbarian-persistent-rage',
  'circle-of-the-land-natural-recovery',
  'draconic-ancestor-black-draconic-breath-weapon-acid',
  'draconic-ancestor-blue-draconic-breath-weapon-lightning',
  'draconic-ancestor-brass-draconic-breath-weapon-fire',
  'draconic-ancestor-bronze-draconic-breath-weapon-lightning',
  'draconic-ancestor-copper-draconic-breath-weapon-acid',
  'draconic-ancestor-gold-draconic-breath-weapon-fire',
  'draconic-ancestor-green-draconic-breath-weapon-poison',
  'draconic-ancestor-red-draconic-breath-weapon-fire',
  'draconic-ancestor-silver-draconic-breath-weapon-cold',
  'draconic-ancestor-white-draconic-breath-weapon-cold',
  'draconic-sorcery-dragon-companion',
  'draconic-sorcery-dragon-wings',
  'dragonborn-draconic-flight',
  'druid-wild-resurgence',
  'dwarf-stonecunning',
  'elf-elven-lineage',
  'fiend-patron-dark-one-s-own-luck',
  'fiend-patron-hurl-through-hell',
  'gnome-gnomish-lineage',
  'gnomish-lineage-forest-gnome-gnomish-lineage-forest-gnome',
  'goliath-giant-ancestry',
  'goliath-large-form',
  'monk-uncanny-metabolism',
  'oath-of-devotion-holy-nimbus',
  'orc-adrenaline-rush',
  'orc-relentless-endurance',
  'paladin-channel-divinity',
  'paladin-faithful-steed',
  'path-of-the-berserker-intimidating-presence',
  'ranger-favored-enemy',
  'ranger-natures-veil',
  'ranger-tireless',
  'rogue-stroke-of-luck',
  'sorcerer-sorcerous-restoration',
  'tiefling-fiendish-legacy',
  'warlock-contact-patron',
  'warlock-magical-cunning',
  'warrior-of-the-open-hand-wholeness-of-body',
  'wizard-arcane-recovery',
];

function featuresOf(pack: Pack): Feature[] {
  const owners: Owner[] = [];
  for (const entry of pack.classes) {
    owners.push(entry, ...(entry.subclasses ?? []));
  }
  for (const entry of pack.species) {
    owners.push(entry, ...(entry.variants ?? []));
  }
  owners.push(...(pack.feats ?? []), ...(pack.backgrounds ?? []));
  return owners.flatMap((owner) => owner.features ?? []);
}

function isModelled(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return false;
  const feature = value as Modelled;
  const hasResource = (feature.resources ?? []).length > 0;
  const hasFreeSpell = (feature.freeSpells ?? []).some((entry) => entry.resource !== undefined);
  if (hasResource || hasFreeSpell || feature.freeCastResource !== undefined) return true;
  return Object.values(feature).some(isModelled);
}

function resourceKeys(value: unknown): string[] {
  if (value === null || typeof value !== 'object') return [];
  const feature = value as Modelled;
  const own = (feature.resources ?? []).map((resource) => resource.key);
  return [...own, ...Object.values(feature).flatMap(resourceKeys)];
}

function unmodelled(pack: Pack): string[] {
  return featuresOf(pack)
    .filter((feature) => LIMITED_USE.test(feature.description ?? '') && !isModelled(feature))
    .map((feature) => feature.key)
    .sort();
}

const english: Pack = JSON.parse(SRD_PACK_JSON);
const spanish: Pack = JSON.parse(SRD_PACK_ES_JSON);

describe('the SRD features that limit their uses', () => {
  it('model every one, apart from the written exceptions and the list still to do', () => {
    const open = unmodelled(english).filter((key) => !NOT_A_POOL.includes(key));

    expect(open).toEqual([...STILL_TO_MODEL].sort());
  });

  it('keeps an exception only while its text still names uses', () => {
    const named = unmodelled(english);

    expect(NOT_A_POOL.filter((key) => !named.includes(key))).toEqual([]);
  });

  it.each([
    ['English', english],
    ['Spanish', spanish],
  ])('lets a Bard recover Bardic Inspiration on a Short Rest from level 5 in the %s pack', (_n, pack) => {
    const feature = featuresOf(pack).find((entry) => entry.key === 'bard-bardic-inspiration');
    const recovery = feature?.resources?.[0]?.recovery;

    expect(recovery).toEqual(
      expect.arrayContaining([
        { event: 'long_rest' },
        { event: 'short_rest', fromLevel: 5 },
      ]),
    );
  });

  it('gives the Spanish pack the same resources on the same features', () => {
    const byFeature = (pack: Pack) =>
      Object.fromEntries(
        featuresOf(pack).map((feature) => [feature.key, resourceKeys(feature).sort()]),
      );

    expect(byFeature(spanish)).toEqual(byFeature(english));
  });
});
