import { describe, expect, it } from 'vitest';

import { SRD_PACK_JSON } from './srdPack';
import { SRD_PACK_ES_JSON } from './srdPackEs';

/** A feature that limits its own uses must model them: a resource, a free
 *  spell with a one-use pool, or an action that can run once per rest. The SRD text is the source of the numbers, so a
 *  feature that names uses or a rest recovery and has neither is a gap. */

interface Modelled {
  resources?: { key: string; recovery?: { event: string; fromLevel?: number }[] }[];
  freeSpells?: { resource?: string }[];
  freeCastResource?: string;
  actions?: { oncePer?: string }[];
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
  // Changes when Bardic Inspiration recovers; the pool carries the recovery.
  'bard-font-of-inspiration',
  // The lineage's own features carry the free casts, one per variant.
  'elf-elven-lineage',
  'gnome-gnomish-lineage',
  'tiefling-fiendish-legacy',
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
  const hasOnceAction = (feature.actions ?? []).some((action) => action.oncePer !== undefined);
  if (hasResource || hasFreeSpell || hasOnceAction || feature.freeCastResource !== undefined) {
    return true;
  }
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

function featureNamed(pack: Pack, key: string): Feature {
  const found = featuresOf(pack).find((entry) => entry.key === key);
  if (found === undefined) throw new Error(`${key} is not in the pack`);
  return found;
}

function resourceOf(pack: Pack, featureKey: string, resourceKey: string): unknown {
  return featureNamed(pack, featureKey).resources?.find((entry) => entry.key === resourceKey);
}

describe('the class and subclass uses', () => {
  it.each([
    ['English', english],
    ['Spanish', spanish],
  ])('counts the Channel Divinity of a Paladin by level in the %s pack', (_name, pack) => {
    expect(resourceOf(pack, 'paladin-channel-divinity', 'paladin-channel-divinity')).toMatchObject({
      maxByLevel: [
        { level: 3, max: 2 },
        { level: 11, max: 3 },
      ],
      recovery: [{ event: 'short_rest', amount: 1 }, { event: 'long_rest' }],
    });
  });

  it.each([
    ['English', english],
    ['Spanish', spanish],
  ])('counts the free Hunter\'s Mark casts of a Ranger by level in the %s pack', (_name, pack) => {
    const feature = featureNamed(pack, 'ranger-favored-enemy');

    expect(feature.freeSpells).toEqual([
      { spell: 'hunters-mark', interval: 'long_rest', resource: 'favored-enemy' },
    ]);
    expect(resourceOf(pack, 'ranger-favored-enemy', 'favored-enemy')).toMatchObject({
      maxByLevel: [
        { level: 1, max: 2 },
        { level: 5, max: 3 },
        { level: 9, max: 4 },
        { level: 13, max: 5 },
        { level: 17, max: 6 },
      ],
    });
  });

  it.each([
    ['ranger-natures-veil', 'natures-veil', 'WIS'],
    ['ranger-tireless', 'tireless', 'WIS'],
    ['warrior-of-the-open-hand-wholeness-of-body', 'wholeness-of-body', 'WIS'],
    ['fiend-patron-dark-one-s-own-luck', 'dark-ones-own-luck', 'CHA'],
  ])('sizes %s by its ability modifier, at least once', (featureKey, resourceKey, ability) => {
    for (const pack of [english, spanish]) {
      expect(resourceOf(pack, featureKey, resourceKey)).toMatchObject({
        max: [{ kind: 'ability_modifier', ability }],
        minimum: 1,
        recovery: [{ event: 'long_rest' }],
      });
    }
  });

  it.each([
    ['oath-of-devotion-holy-nimbus', 'holy-nimbus', { kind: 'spell_slot', level: 5 }],
    ['draconic-sorcery-dragon-wings', 'dragon-wings', { kind: 'resource', resource: 'sorcery-points', amount: 3 }],
    ['path-of-the-berserker-intimidating-presence', 'intimidating-presence', { kind: 'resource', resource: 'rage', amount: 1 }],
  ])('restores %s by paying what the text names', (featureKey, resourceKey, cost) => {
    for (const pack of [english, spanish]) {
      const restore = featureNamed(pack, featureKey).actions?.find((action) =>
        JSON.stringify(action).includes(`"regain","resource":"${resourceKey}"`),
      );

      expect(restore).toMatchObject({ costs: [expect.objectContaining(cost)] });
    }
  });

  it('makes Wish through Divine Intervention wait 2d4 Long Rests', () => {
    for (const pack of [english, spanish]) {
      const feature = featureNamed(pack, 'cleric-greater-divine-intervention');

      expect(feature.resources).toEqual([
        expect.objectContaining({
          key: 'greater-divine-intervention',
          max: [{ kind: 'constant', amount: 1 }],
          recovery: [{ event: 'long_rest', restDice: '2d4' }],
        }),
      ]);
      expect(feature.actions).toEqual([
        expect.objectContaining({
          costs: [
            expect.objectContaining({ resource: 'divine-intervention' }),
            expect.objectContaining({ resource: 'greater-divine-intervention' }),
          ],
        }),
      ]);
    }
  });

  it('gives Magical Cunning half the Pact Magic slots, and all of them at level 20', () => {
    for (const pack of [english, spanish]) {
      expect(featureNamed(pack, 'warlock-magical-cunning').actions).toEqual([
        expect.objectContaining({
          oncePer: 'long_rest',
          maxLevel: 19,
          slotRestore: { pool: 'pact', budgetKind: 'half_max', rounding: 'up' },
        }),
        expect.objectContaining({
          oncePer: 'long_rest',
          minLevel: 20,
          slotRestore: { pool: 'pact', budgetKind: 'all' },
        }),
      ]);
    }
  });

  it('casts the spell a feature names without a slot, once until a Long Rest', () => {
    for (const [featureKey, spell] of [
      ['paladin-faithful-steed', 'find-steed'],
      ['draconic-sorcery-dragon-companion', 'summon-dragon'],
      ['warlock-contact-patron', 'contact-other-plane'],
    ]) {
      for (const pack of [english, spanish]) {
        expect(featureNamed(pack, featureKey).freeSpells).toEqual([
          expect.objectContaining({ spell, interval: 'long_rest', resource: expect.any(String) }),
        ]);
      }
    }
  });
});

const PROFICIENCY_USES = [{ kind: 'proficiency_bonus' }];

describe('the species uses', () => {
  const variantFeatures = (pack: Pack, speciesKey: string) =>
    (pack.species.find((entry) => entry.key === speciesKey)?.variants ?? []).flatMap(
      (variant) => variant.features ?? [],
    );

  it.each([
    ['English', english],
    ['Spanish', spanish],
  ])('gives every Breath Weapon a Proficiency Bonus pool in the %s pack', (_name, pack) => {
    const breath = variantFeatures(pack, 'dragonborn').filter((feature) =>
      feature.key.includes('-draconic-breath-weapon-'),
    );

    expect(breath).toHaveLength(10);
    for (const feature of breath) {
      expect(feature.resources).toEqual([
        expect.objectContaining({ max: PROFICIENCY_USES, recovery: [{ event: 'long_rest' }] }),
      ]);
    }
  });

  it.each([
    ['dwarf-stonecunning', [{ event: 'long_rest' }]],
    ['goliath-giant-ancestry', [{ event: 'long_rest' }]],
    ['orc-adrenaline-rush', [{ event: 'short_rest' }, { event: 'long_rest' }]],
  ])('counts %s by the Proficiency Bonus', (featureKey, recovery) => {
    for (const pack of [english, spanish]) {
      expect(featureNamed(pack, featureKey).resources).toEqual([
        expect.objectContaining({ max: PROFICIENCY_USES, recovery }),
      ]);
    }
  });

  it.each(['dragonborn-draconic-flight', 'goliath-large-form', 'orc-relentless-endurance'])(
    'allows %s once until a Long Rest',
    (featureKey) => {
      for (const pack of [english, spanish]) {
        expect(featureNamed(pack, featureKey).resources).toEqual([
          expect.objectContaining({
            max: [{ kind: 'constant', amount: 1 }],
            recovery: [{ event: 'long_rest' }],
          }),
        ]);
      }
    },
  );

  it('casts the Forest Gnome spell as often as the Proficiency Bonus', () => {
    for (const pack of [english, spanish]) {
      const feature = variantFeatures(pack, 'gnome').find((entry) =>
        entry.key.endsWith('-forest-gnome-gnomish-lineage-forest-gnome'),
      );

      expect(feature?.freeSpells).toEqual([
        expect.objectContaining({ spell: 'speak-with-animals', interval: 'long_rest' }),
      ]);
      expect(feature?.resources).toEqual([
        expect.objectContaining({ max: PROFICIENCY_USES, recovery: [{ event: 'long_rest' }] }),
      ]);
    }
  });

  it.each([
    ['elf', 'elven-lineage', 'faerie-fire'],
    ['tiefling', 'fiendish-legacy', 'hellish-rebuke'],
  ])('casts the level 3 spell of the %s lineage once without a slot', (species, _kind, spell) => {
    for (const pack of [english, spanish]) {
      const feature = variantFeatures(pack, species).find((entry) =>
        entry.key.endsWith(`-lineage-spell-${spell}`),
      );

      expect(feature?.freeSpells).toEqual([
        expect.objectContaining({ spell, interval: 'long_rest', resource: expect.any(String) }),
      ]);
    }
  });

  it('leaves the level 1 cantrips of a lineage unlimited', () => {
    const cantrip = variantFeatures(english, 'elf').find((entry) =>
      entry.key.endsWith('-lineage-spell-dancing-lights'),
    );

    expect(cantrip?.freeSpells).toBeUndefined();
  });
});

describe('the SRD features that limit their uses', () => {
  it('models every one, apart from the written exceptions', () => {
    const open = unmodelled(english).filter((key) => !NOT_A_POOL.includes(key));

    expect(open).toEqual([]);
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
