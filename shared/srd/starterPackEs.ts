import type { PackFile } from '../models/ContentPack';

/** The Spanish edition of the app's own starters. Same source key, premade
 *  keys and content refs as the English edition, so a switch replaces the
 *  names and descriptions without touching a saved character. */
const starterPackEs: PackFile = {
  format: 'ember-codex.pack',
  formatVersion: 1,
  source: {
    key: 'ember-starters',
    name: 'Iniciados de Ember Codex',
    version: '1.0.0',
    locale: 'es',
    license: null,
    attribution: null,
  },
  premades: [
    {
      key: 'ironhand',
      name: 'Bran Mano de Hierro',
      description: 'Un soldado firme que mantiene la formación cuando el camino se tuerce.',
      class: 'srd-5.2.1/fighter',
      species: 'srd-5.2.1/human',
      background: 'srd-5.2.1/soldier',
    },
    {
      key: 'nightshade',
      name: 'Lia Belladona',
      description: 'Una alta elfa de manos rápidas que aprendió la ciudad desde sus callejones.',
      class: 'srd-5.2.1/rogue',
      species: 'srd-5.2.1/elf',
      variant: 'srd-5.2.1/elven-lineage-high-elf',
      background: 'srd-5.2.1/criminal',
    },
    {
      key: 'stonefoot',
      name: 'Torgga Pie de Piedra',
      description: 'Una enana que responde a los problemas con un escudo y un carácter explosivo.',
      class: 'srd-5.2.1/barbarian',
      species: 'srd-5.2.1/dwarf',
      background: 'srd-5.2.1/soldier',
    },
  ],
};

export const STARTER_PACK_ES_JSON: string = JSON.stringify(starterPackEs);
