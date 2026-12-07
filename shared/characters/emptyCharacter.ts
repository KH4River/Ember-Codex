import type { Character } from '../models/Character';
import { ABILITY_CODES } from '../models/Character';

/** A new character before any creation step has run. Quick Build fills this in
 *  and the creation page starts from the same shape, so both paths produce
 *  ordinary character data. */
export function emptyCharacter(uuid: string, name = ''): Character {
  return {
    uuid,
    name,
    image: { src: 'https://placehold.co/100x100', altText: 'Placeholder image' },
    species: '',
    variant: null,
    background: '',
    experiencePoints: 0,
    hp: { max: 1, current: 1, temp: 0 },
    inspiration: false,
    rests: { short: 0, long: 0 },
    identity: {
      alignment: null,
      appearance: null,
      backstory: null,
      personalityTraits: null,
      ideals: null,
      bonds: null,
      flaws: null,
    },
    rules: {
      hpType: 'fixed',
      hpRollL1: null,
      ignoreCoinWeight: true,
      obeyMulticlassRequirements: false,
      abilityMethod: 'manual',
      strictRules: false,
      allowCustomEquipment: false,
      armourClassOverride: null,
      speedOverride: null,
    },
    abilities: ABILITY_CODES.map((ability) => ({ ability, base: 10, proficient: false })),
    backgroundAsi: [],
    skills: [],
    featureChoices: [],
    tools: [],
    languages: [],
    classes: [],
    grantPicks: [],
    asiBonuses: [],
    originFeats: [],
    epicBoons: [],
    invocations: [],
    grantedSpells: [],
    spells: [],
    cantrips: [],
    items: [],
    goldCp: 0,
    startingOptions: [],
    purchases: [],
    conditions: [],
    effects: [],
    damageModifiers: [],
    spellSlotSpends: [],
  };
}
