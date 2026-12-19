import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { SheetResource } from '../models/Sheet';
import { feature, sheetWith } from '../testing/sheet-fixture';
import { featureSections } from './sheetFeatureSections';

const t = (message: MessageRef): string => translate(EN, message);

const pool = (change: Partial<SheetResource>): SheetResource =>
  ({
    ref: 'test/pool',
    name: 'Pool',
    classRef: null,
    featureRef: null,
    terms: [],
    maxByLevel: [],
    minimum: 0,
    recovery: [],
    manual: false,
    level: 1,
    spent: 0,
    maxOverride: 2,
    shortRestGeneration: 0,
    longRestGeneration: 0,
    ...change,
  }) as SheetResource;

const fighter = {
  ownerKind: 'class' as const,
  owner: 'test/fighter',
  ownerName: 'Fighter',
};

const features = [
  feature({ ...fighter, ref: 'test/fighting-style', name: 'Fighting Style', level: 1 }),
  feature({ ...fighter, ref: 'test/second-wind', name: 'Second Wind', level: 1 }),
  feature({ ...fighter, ref: 'test/action-surge', name: 'Action Surge', level: 2 }),
  feature({
    ref: 'test/lucky',
    name: 'Lucky',
    ownerKind: 'species',
    owner: 'test/halfling',
    ownerName: 'Halfling',
    level: null,
  }),
  feature({
    ref: 'test/soldier-feat',
    name: 'Savage Attacker',
    ownerKind: 'background',
    owner: 'test/soldier',
    ownerName: 'Soldier',
    level: null,
  }),
];

describe('featureSections', () => {
  it('keeps the groups by source in class, species, background order', () => {
    const { sections } = featureSections(sheetWith({ features }), t);
    expect(sections.map((section) => [section.kindLabel, section.label])).toEqual([
      ['Class', 'Fighter'],
      ['Species', 'Halfling'],
      ['Background', 'Soldier'],
    ]);
  });

  it('puts features with pools before the rest, keeping the order inside each part', () => {
    const sheet = sheetWith({
      features,
      resources: [
        pool({ ref: 'test/surge', name: 'Action Surge', featureRef: 'test/action-surge' }),
        pool({ ref: 'test/wind', name: 'Second Wind', featureRef: 'test/second-wind' }),
      ],
    });
    const [section] = featureSections(sheet, t).sections;
    expect(section.entries.map((entry) => entry.feature.name)).toEqual([
      'Second Wind',
      'Action Surge',
      'Fighting Style',
    ]);
  });

  it('leaves the existing order when no feature has a pool', () => {
    const [section] = featureSections(sheetWith({ features }), t).sections;
    expect(section.entries.map((entry) => entry.feature.name)).toEqual([
      'Fighting Style',
      'Second Wind',
      'Action Surge',
    ]);
  });

  it('attaches every pool of a feature to its entry', () => {
    const sheet = sheetWith({
      features,
      resources: [
        pool({ ref: 'test/one', name: 'One', featureRef: 'test/second-wind' }),
        pool({ ref: 'test/two', name: 'Two', featureRef: 'test/second-wind' }),
      ],
    });
    const [section] = featureSections(sheet, t).sections;
    const entry = section.entries[0];
    expect(entry.feature.name).toBe('Second Wind');
    expect(entry.pools.map((row) => row.name)).toEqual(['One', 'Two']);
  });

  it('reports a pool whose feature is not drawn as unplaced', () => {
    const sheet = sheetWith({
      features,
      resources: [
        pool({ ref: 'test/loose', name: 'Loose', featureRef: null, classRef: 'test/fighter' }),
        pool({ ref: 'test/gone', name: 'Gone', featureRef: 'test/not-on-sheet' }),
        pool({ ref: 'test/wind', name: 'Second Wind', featureRef: 'test/second-wind' }),
      ],
    });
    const { sections, unplaced } = featureSections(sheet, t);
    expect(unplaced.map((row) => row.name)).toEqual(['Loose', 'Gone']);
    expect(sections[0].entries[0].pools.map((row) => row.name)).toEqual(['Second Wind']);
  });

  it('keeps a pool with no maximum yet', () => {
    const sheet = sheetWith({
      features,
      resources: [
        pool({ ref: 'test/typed', name: 'Typed', featureRef: 'test/lucky', manual: true, maxOverride: null }),
      ],
    });
    const species = featureSections(sheet, t).sections[1];
    const [row] = species.entries[0].pools;
    expect(row.typed).toBe(true);
    expect(row.pips).toEqual([]);
  });
});
