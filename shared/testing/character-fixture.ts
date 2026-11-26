import type { Character } from '../models/Character';

/** A character with one row in every table, pointing at the content in
 *  pack-fixture.ts. The lists are in the repository's export order, so a
 *  load/export of this fixture equals the fixture itself. */
export const characterFixture: Character = {
  uuid: '8b1f0000-0000-4000-8000-000000000001',
  name: 'Thia',
  image: {
    src: 'https://placehold.co/100x100',
    altText: 'Thia, a high elf fighter',
  },
  species: 'my-homebrew/elf',
  variant: 'my-homebrew/high-elf',
  background: 'my-homebrew/wayfarer',
  experiencePoints: 0,
  hp: { max: 10, current: 7, temp: 2 },
  inspiration: true,
  rests: { short: 1, long: 2 },
  rules: {
    hpType: 'fixed',
    hpRollL1: null,
    ignoreCoinWeight: true,
    obeyMulticlassRequirements: true,
  },
  abilities: [
    { ability: 'STR', base: 15, proficient: true },
    { ability: 'DEX', base: 14, proficient: false },
    { ability: 'CON', base: 13, proficient: true },
    { ability: 'INT', base: 12, proficient: false },
    { ability: 'WIS', base: 10, proficient: false },
    { ability: 'CHA', base: 8, proficient: false },
  ],
  backgroundAsi: [
    { ability: 'DEX', bonus: 1 },
    { ability: 'CON', bonus: 1 },
    { ability: 'WIS', bonus: 1 },
  ],
  skills: [
    { skill: 'my-homebrew/skyriding', proficient: true },
    { skill: 'my-homebrew/stealth', proficient: true },
  ],
  tools: [
    { tool: 'my-homebrew/smiths-tools', proficient: true },
    { tool: 'my-homebrew/thieves-tools', proficient: true },
  ],
  classes: [
    { class: 'my-homebrew/fighter', level: 4, subclass: 'my-homebrew/champion' },
    { class: 'my-homebrew/star-priest', level: 1, subclass: null },
  ],
  grantPicks: [
    {
      class: 'my-homebrew/fighter',
      level: 1,
      kind: 'fighting_style',
      pickNo: 1,
      feat: 'my-homebrew/ember-brand',
      item: null,
    },
    {
      class: 'my-homebrew/fighter',
      level: 1,
      kind: 'weapon_mastery',
      pickNo: 1,
      feat: null,
      item: 'my-homebrew/longsword',
    },
    {
      class: 'my-homebrew/fighter',
      level: 4,
      kind: 'asi_or_feat',
      pickNo: 1,
      feat: null,
      item: null,
    },
  ],
  asiBonuses: [
    { class: 'my-homebrew/fighter', level: 4, pickNo: 1, ability: 'STR', bonus: 2 },
  ],
  originFeats: [{ feat: 'my-homebrew/alert', origin: 'background' }],
  epicBoons: [{ feat: 'my-homebrew/ember-brand', thresholdXp: 30000 }],
  grantedSpells: [{ feature: 'my-homebrew/star-favor', spell: 'my-homebrew/word-of-light' }],
  spells: [{ spell: 'srd-lite/fireball', class: 'my-homebrew/star-priest', prepared: true }],
  cantrips: [{ spell: 'my-homebrew/word-of-light', class: 'my-homebrew/star-priest' }],
  items: [{ item: 'my-homebrew/longsword', quantity: 1, equipped: true, attuned: false }],
  conditions: [
    { condition: 'frightened', remainingRounds: null, severity: 1 },
    { condition: 'my-homebrew/marked', remainingRounds: 3, severity: 1 },
  ],
  effects: [
    {
      effect: 'my-homebrew/second-wind-heal',
      usesSpent: 1,
      shortRestGeneration: 0,
      longRestGeneration: 0,
    },
  ],
  damageModifiers: [
    {
      damageType: 'cold',
      relation: 'resistant',
      species: null,
      variant: null,
      feature: null,
      item: 'my-homebrew/longsword',
      conditionsNote: 'while the sword is drawn',
    },
    {
      damageType: 'fire',
      relation: 'resistant',
      species: null,
      variant: null,
      feature: 'my-homebrew/second-wind',
      item: null,
      conditionsNote: 'while the feature is active',
    },
    {
      damageType: 'necrotic',
      relation: 'immune',
      species: null,
      variant: null,
      feature: null,
      item: null,
      conditionsNote: null,
    },
    {
      damageType: 'poison',
      relation: 'resistant',
      species: 'my-homebrew/elf',
      variant: null,
      feature: null,
      item: null,
      conditionsNote: null,
    },
    {
      damageType: 'psychic',
      relation: 'vulnerable',
      species: null,
      variant: 'my-homebrew/high-elf',
      feature: null,
      item: null,
      conditionsNote: null,
    },
  ],
  spellSlotSpends: [
    {
      class: 'my-homebrew/star-priest',
      slotLevel: 1,
      spent: 1,
      shortRestGeneration: 0,
      longRestGeneration: 0,
    },
  ],
};
