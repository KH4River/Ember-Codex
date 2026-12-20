import type {
  BackgroundDetail,
  ClassChoice,
  ClassOptions,
  CreationContent,
  ItemDetail,
  WeaponChoice,
} from '../models/Character';
import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';

import { abilityScoreProblems } from './abilityScores';
import { buildGrantPlan, grantPlanProblems } from './grants';
import { buildProficiencyPlanFor, proficiencyProblems } from './proficiencies';
import { canQuickBuild, quickBuildCharacter, quickBuildNeeds } from './quickBuild';

const longsword: WeaponChoice = {
  ref: 'pack/longsword',
  name: 'Longsword',
  category: 'martial_melee',
  damageDice: '1d8',
  damageType: 'slashing',
  properties: [],
  mastery: 'sap',
};

const shortsword: WeaponChoice = {
  ref: 'pack/shortsword',
  name: 'Shortsword',
  category: 'martial_melee',
  damageDice: '1d6',
  damageType: 'piercing',
  properties: ['light'],
  mastery: 'vex',
};

const chainShirt: ItemDetail = {
  ref: 'pack/chain-shirt',
  name: 'Chain Shirt',
  weight: 20,
  costCp: 5000,
  requiresAttunement: false,
  ammunition: false,
  description: null,
  weapon: null,
  armour: {
    type: 'medium',
    baseAc: 13,
    maxDexBonus: 2,
    stealthDisadvantage: false,
  },
};

const fighter: ClassChoice = {
  ref: 'pack/fighter',
  name: 'Fighter',
  hitDie: 10,
  savingThrows: ['STR', 'CON'],
  skills: [],
  tools: [],
  skillChoice: { choose: 1, from: [{ ref: 'pack/stealth', name: 'Stealth' }] },
  toolChoice: {
    choose: 1,
    from: [{ ref: 'pack/thieves-tools', name: "Thieves' Tools" }],
  },
  subclasses: [],
  grantSlots: [
    { level: 1, kind: 'fighting_style', opens: 1 },
    { level: 1, kind: 'weapon_mastery', opens: 2 },
  ],
  cantripCounts: [],
  preparedCounts: [],
  spellSlots: [],
  slotRecovery: null,
  masteryCategories: ['martial_melee', 'simple_melee'],
  armourTypes: ['light', 'medium', 'heavy', 'shield'],
  multiclassPrereqs: [{ choose: 1, minScore: 13, from: ['STR', 'DEX'] }],
  spellcastingAbility: null,
  castingProgression: 'none',
  weaponCategories: [],
  features: [],
};

const scholar: BackgroundDetail = {
  ref: 'pack/scholar',
  name: 'Scholar',
  abilities: ['INT', 'WIS', 'CHA'],
  originFeats: [{ ref: 'pack/magic-initiate', name: 'Magic Initiate' }],
  skills: [{ ref: 'pack/arcana', name: 'Arcana' }],
  tools: [],
  toolChoice: null,
  features: [],
  languages: [],
};

const soldier: BackgroundDetail = {
  ref: 'pack/soldier',
  name: 'Soldier',
  abilities: ['STR', 'DEX', 'CON'],
  originFeats: [],
  skills: [{ ref: 'pack/athletics', name: 'Athletics' }],
  tools: [{ ref: 'pack/smiths-tools', name: "Smith's Tools" }],
  toolChoice: null,
  features: [],
  languages: [],
};

const options: ClassOptions = {
  feats: [
    {
      ref: 'pack/defense',
      name: 'Defense',
      category: 'fighting_style',
      prerequisites: [],
    },
    {
      ref: 'pack/alert',
      name: 'Alert',
      category: 'general',
      prerequisites: [{ ability: 'DEX', minScore: 13 }],
    },
  ],
  spells: [],
  weapons: [longsword, shortsword],
};

const content: CreationContent = {
  skills: [
    { ref: 'pack/athletics', name: 'Athletics' },
    { ref: 'pack/stealth', name: 'Stealth' },
    { ref: 'pack/arcana', name: 'Arcana' },
  ],
  tools: [{ ref: 'pack/thieves-tools', name: "Thieves' Tools" }],
  items: [chainShirt],
  conditions: [],
  languages: [],
  backgrounds: [scholar, soldier],
  originFeats: [{ ref: 'pack/alert', name: 'Alert' }],
  feats: [],
  startingEquipment: [],
};

function build(overrides: Partial<Parameters<typeof quickBuildCharacter>[0]> = {}) {
  return quickBuildCharacter(
    {
      uuid: '8b1f0000-0000-4000-8000-000000000002',
      name: 'Thia',
      classRef: 'pack/fighter',
      speciesRef: 'pack/human',
      ...overrides,
    },
    { classes: [fighter], content, options },
  );
}

describe('Quick Build', () => {
  it('builds an ordinary character that the creation checks accept', () => {
    const result = build();
    expect(result).not.toBeNull();
    const character = result!.character;

    expect(character.name).toBe('Thia');
    expect(character.species).toBe('pack/human');
    expect(character.classes).toEqual([
      { class: 'pack/fighter', level: 1, subclass: null },
    ]);
    expect(character.abilities.map((entry) => entry.base)).toEqual([
      15, 14, 13, 12, 10, 8,
    ]);
    expect(character.backgroundAsi).toEqual([
      { ability: 'STR', bonus: 2 },
      { ability: 'DEX', bonus: 1 },
    ]);
    expect(character.skills.map((entry) => entry.skill)).toEqual([
      'pack/athletics',
      'pack/stealth',
    ]);
    expect(character.tools.map((entry) => entry.tool)).toEqual([
      'pack/smiths-tools',
      'pack/thieves-tools',
    ]);
    expect(character.grantPicks).toEqual([
      {
        class: 'pack/fighter',
        level: 1,
        kind: 'fighting_style',
        pickNo: 1,
        feat: 'pack/defense',
        item: null,
      },
      {
        class: 'pack/fighter',
        level: 1,
        kind: 'weapon_mastery',
        pickNo: 1,
        feat: null,
        item: 'pack/longsword',
      },
      {
        class: 'pack/fighter',
        level: 1,
        kind: 'weapon_mastery',
        pickNo: 2,
        feat: null,
        item: 'pack/shortsword',
      },
    ]);
    expect(character.items).toEqual([
      { item: 'pack/chain-shirt', quantity: 1, equipped: true, attuned: false },
      { item: 'pack/longsword', quantity: 1, equipped: true, attuned: false },
    ]);
    expect(character.originFeats).toEqual([
      { feat: 'pack/alert', origin: 'background' },
    ]);
    expect(character.hp).toEqual({ max: 11, current: 11, temp: 0 });

    expect(
      grantPlanProblems(
        buildGrantPlan(character.classes, [fighter]),
        character.grantPicks,
        character.asiBonuses,
      ),
    ).toEqual([]);
    expect(
      proficiencyProblems(
        buildProficiencyPlanFor(soldier, [fighter], []),
        character,
      ),
    ).toEqual([]);
    expect(abilityScoreProblems(character, 'standard')).toEqual([]);
    expect(result!.notes).toContain('Chose the background "Soldier".');
  });

  it('keeps the class and species the caller chose when randomizing', () => {
    const first = build({ random: () => 0.99 });
    const second = build({ random: () => 0.99 });

    expect(first).toEqual(second);
    expect(first!.character.classes).toEqual([
      { class: 'pack/fighter', level: 1, subclass: null },
    ]);
    expect(first!.character.species).toBe('pack/human');
    expect(first!.character.name).toBe('Thia');
  });

  it('uses an ability score improvement when no general feat is legal', () => {
    const asiFighter: ClassChoice = {
      ...fighter,
      grantSlots: [{ level: 1, kind: 'asi_or_feat', opens: 1 }],
    };
    const result = quickBuildCharacter(
      {
        uuid: '8b1f0000-0000-4000-8000-000000000003',
        name: 'Thia',
        classRef: 'pack/fighter',
        speciesRef: 'pack/human',
      },
      {
        classes: [asiFighter],
        content,
        options: { ...options, feats: [options.feats[0]] },
      },
    );

    expect(result).not.toBeNull();
    expect(result!.character.grantPicks).toEqual([
      {
        class: 'pack/fighter',
        level: 1,
        kind: 'asi_or_feat',
        pickNo: 1,
        feat: null,
        item: null,
      },
    ]);
    expect(result!.character.asiBonuses).toEqual([
      { class: 'pack/fighter', level: 1, pickNo: 1, ability: 'STR', bonus: 1 },
      { class: 'pack/fighter', level: 1, pickNo: 1, ability: 'DEX', bonus: 1 },
    ]);
    expect(
      grantPlanProblems(
        buildGrantPlan(result!.character.classes, [asiFighter]),
        result!.character.grantPicks,
        result!.character.asiBonuses,
      ),
    ).toEqual([]);
  });

  it('routes a feat named after the class feature to the ASI branch', () => {
    const asiFighter: ClassChoice = {
      ...fighter,
      grantSlots: [{ level: 1, kind: 'asi_or_feat', opens: 1 }],
      features: [
        {
          ref: 'pack/fighter-asi',
          name: 'Ability Score Improvement',
          description: 'You gain the Ability Score Improvement feat or another feat.',
          level: 1,
          grantedSpells: [],
          choices: [],
        },
      ],
    };
    const result = quickBuildCharacter(
      {
        uuid: '8b1f0000-0000-4000-8000-000000000005',
        name: 'Thia',
        classRef: 'pack/fighter',
        speciesRef: 'pack/human',
      },
      {
        classes: [asiFighter],
        content,
        options: {
          ...options,
          feats: [
            {
              ref: 'pack/ability-score-improvement',
              name: 'Ability Score Improvement',
              category: 'general',
              prerequisites: [],
            },
          ],
        },
      },
    );

    expect(result).not.toBeNull();
    expect(result!.character.grantPicks[0].feat).toBeNull();
    expect(result!.character.asiBonuses).toHaveLength(2);
  });

  it('leaves a slot open and says so when its content is missing', () => {
    const result = quickBuildCharacter(
      {
        uuid: '8b1f0000-0000-4000-8000-000000000004',
        name: 'Thia',
        classRef: 'pack/fighter',
        speciesRef: 'pack/human',
      },
      {
        classes: [fighter],
        content,
        options: { ...options, feats: [options.feats[1]] },
      },
    );

    expect(result).not.toBeNull();
    expect(result!.character.grantPicks[0]).toEqual({
      class: 'pack/fighter',
      level: 1,
      kind: 'fighting_style',
      pickNo: 1,
      feat: null,
      item: null,
    });
    expect(result!.notes.join(' ')).toContain('No fighting style content');
    expect(
      grantPlanProblems(
        buildGrantPlan(result!.character.classes, [fighter]),
        result!.character.grantPicks,
        result!.character.asiBonuses,
      ).length,
    ).toBeGreaterThan(0);
  });

  it('leaves choices a later level opens unanswered', () => {
    const tactic = (ref: string, level: number) => ({
      ref,
      name: ref,
      description: '',
      level,
      grantedSpells: [],
      choices: [{ key: 'k', kind: 'language', choose: 1, counts: [], options: [] }],
    });
    const later: ClassChoice = {
      ...fighter,
      features: [tactic('pack/first', 1), tactic('pack/eighteenth', 18)],
    };

    const result = quickBuildCharacter(
      {
        uuid: '8b1f0000-0000-4000-8000-000000000006',
        name: 'Thia',
        classRef: 'pack/fighter',
        speciesRef: 'pack/human',
      },
      {
        classes: [later],
        content: { ...content, languages: [{ ref: 'pack/elvish', name: 'Elvish' }] },
        options,
      },
    );

    expect(result!.character.featureChoices.map((choice) => choice.feature)).toEqual([
      'pack/first',
    ]);
  });

  it('returns nothing for a class the sources do not contain', () => {
    expect(
      quickBuildCharacter(
        {
          uuid: '8b1f0000-0000-4000-8000-000000000005',
          name: 'Thia',
          classRef: 'pack/wizard',
          speciesRef: 'pack/human',
        },
        { classes: [fighter], content, options },
      ),
    ).toBeNull();
  });
});

describe('quickBuildNeeds', () => {
  const t = (message: MessageRef): string => translate(EN, message);

  it('asks for name, class and species', () => {
    const nothing = { classRef: '', speciesRef: '' };
    expect(quickBuildNeeds('  ', nothing, t)).toHaveLength(3);
    expect(canQuickBuild('  ', nothing)).toBe(false);
    expect(canQuickBuild('Ada', { classRef: 'c', speciesRef: 's' })).toBe(true);
  });
});
