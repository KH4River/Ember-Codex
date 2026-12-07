import type { PackFile } from '../models/ContentPack';

/** The app's own level-1 starters. They are a pack like any other, so the
 *  premade picker stays pack-driven and the generated character is ordinary
 *  data. The content refs point at the bundled SRD pack. */
const starterPack: PackFile = {
  format: 'ember-codex.pack',
  formatVersion: 1,
  source: {
    key: 'ember-starters',
    name: 'Ember Codex Starters',
    version: '1.0.0',
    locale: 'en',
    license: null,
    attribution: null,
  },
  premades: [
    {
      key: 'ironhand',
      name: 'Bran Ironhand',
      description: 'A steady soldier who keeps the line when the road turns bad.',
      class: 'srd-5.2.1/fighter',
      species: 'srd-5.2.1/human',
      background: 'srd-5.2.1/soldier',
    },
    {
      key: 'nightshade',
      name: 'Lia Nightshade',
      description: 'A quick-handed High Elf who learned the city from its alleys.',
      class: 'srd-5.2.1/rogue',
      species: 'srd-5.2.1/elf',
      variant: 'srd-5.2.1/elven-lineage-high-elf',
      background: 'srd-5.2.1/criminal',
    },
    {
      key: 'stonefoot',
      name: 'Torgga Stonefoot',
      description: 'A dwarf who answers trouble with a shield and a short temper.',
      class: 'srd-5.2.1/barbarian',
      species: 'srd-5.2.1/dwarf',
      background: 'srd-5.2.1/soldier',
    },
  ],
};

export const STARTER_PACK_KEY = starterPack.source.key;
export const STARTER_PACK_JSON: string = JSON.stringify(starterPack);
