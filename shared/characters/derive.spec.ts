import { characterFixture } from '../testing/character-fixture';
import type { SheetData, SheetEffect, SheetEffectRollModifier, SheetItemContent } from '../models/Sheet';

import {
  abilityModifier,
  applyClassSavingThrows,
  criticalThreshold,
  deriveSheet,
  derivedHpMax,
  derivedHpMaxForClasses,
  effectRollBonus,
  effectiveAbilityScore,
  liveEffects,
  speedWithEffects,
  speedsWithEffects,
} from './derive';

function effect(overrides: Partial<SheetEffect> = {}): SheetEffect {
  return {
    ref: 'test/effect',
    source: 'test/source',
    name: 'Test Effect',
    speeds: [],
    senses: [],
    abilityModifiers: [],
    armourClass: null,
    rollModifiers: [],
    requiresActive: false,
    critThreshold: null,
    weaponProperties: [],
    conditionModifiers: [],
    damageModifiers: [],
    saveProficiencies: [],
    actionOverrides: [],
    extraActions: 0,
    hpMaxBonus: 0,
    recharge: null,
    ...overrides,
  };
}

function basicSheet(overrides: Partial<SheetData> = {}): SheetData {
  return {
    character: characterFixture,
    resources: [],
    actions: [],
    activeEffects: [],
    concentration: null,
    combat: {
      round: 0,
      turn: 0,
      active: false,
      deathSaveSuccesses: 0,
      deathSaveFailures: 0,
    },
    conditions: [],
    conditionContent: [],
    uses: [],
    actionUses: [],
    spellSlots: [],
    rollLog: [],
    skills: [],
    classes: [],
    items: [],
    spells: [],
    features: [],
    effects: [],
    training: { armourTypes: ['light', 'medium', 'heavy', 'shield'], weaponCategories: [], weaponLimits: [], tools: [], languages: [] },
    speed: 30,
    useDetails: [],
    spellSlotMax: [],
    ...overrides,
  };
}

function rollModifier(overrides: Partial<SheetEffectRollModifier> = {}): SheetEffectRollModifier {
  return {
    scope: 'ability_check',
    ability: null,
    kind: 'flat',
    amount: 0,
    dice: null,
    damageType: null,
    trigger: null,
    id: 0,
    limit: 'none',
    basis: null,
    multiplier: { numerator: 1, denominator: 1 },
    when: null,
    ...overrides,
  };
}

function armourItem(
  ref: string,
  type: 'medium' | 'shield',
  baseAc: number,
  maxDexBonus: number | null,
): SheetItemContent {
  return {
    ref,
    name: ref,
    weight: 0,
    costCp: 0,
    requiresAttunement: false,
    isMagicalItem: false,
    hasEffects: false,
    description: null,
    armour: { type, baseAc, maxDexBonus, stealthDisadvantage: false },
    weapon: null,
  };
}

describe('derived character values', () => {
  it('adds background and ASI bonuses to the base score', () => {
    expect(effectiveAbilityScore(characterFixture, 'CON')).toBe(14);
    expect(effectiveAbilityScore(characterFixture, 'STR')).toBe(17);
  });

  it('uses the 2024 formula: level 1 is the die plus CON, later levels add half the die plus one', () => {
    expect(abilityModifier(14)).toBe(2);
    expect(derivedHpMax(characterFixture, 10, 1)).toBe(12);
    expect(derivedHpMax(characterFixture, 10, 4)).toBe(36);
  });

  it('takes the first class die and the fixed value for every other class level', () => {
    expect(
      derivedHpMaxForClasses(characterFixture, [
        { hitDie: 10, level: 4 },
        { hitDie: 8, level: 1 },
      ]),
    ).toBe(43);
  });

  it('takes saving-throw proficiency from the class, not the ability rows', () => {
    const abilities = applyClassSavingThrows(characterFixture.abilities, ['STR', 'CON']);

    expect(abilities.filter((entry) => entry.proficient).map((entry) => entry.ability)).toEqual([
      'STR',
      'CON',
    ]);
  });

  it('derives AC, saves, skills, initiative and spell DC from the sheet content', () => {
    const sheet: SheetData = {
      character: {
        ...characterFixture,
        items: [
          { item: 'pack/chain-shirt', quantity: 1, equipped: true, attuned: false },
          { item: 'pack/shield', quantity: 1, equipped: true, attuned: false },
        ],
        skills: [
          { skill: 'my-homebrew/skyriding', proficient: true, expertise: true },
          { skill: 'pack/athletics', proficient: false, expertise: false },
        ],
      },
      resources: [],
      actions: [],
      activeEffects: [],
      concentration: null,
      combat: {
        round: 0,
        turn: 0,
        active: false,
        deathSaveSuccesses: 0,
        deathSaveFailures: 0,
      },
      conditions: [],
      conditionContent: [],
      uses: [],
      actionUses: [],
      spellSlots: [],
      rollLog: [],
      skills: [
        { ref: 'my-homebrew/skyriding', name: 'Skyriding', ability: 'DEX' },
        { ref: 'pack/athletics', name: 'Athletics', ability: 'STR' },
        { ref: 'pack/perception', name: 'Perception', ability: 'WIS' },
      ],
      classes: [
        {
          ref: 'my-homebrew/fighter',
          name: 'Fighter',
          level: 4,
          hitDie: 10,
          spellcastingAbility: null,
          castingProgression: 'none',
        },
        {
          ref: 'my-homebrew/star-priest',
          name: 'Star Priest',
          level: 1,
          hitDie: 8,
          spellcastingAbility: 'WIS',
          castingProgression: 'full',
        },
      ],
      items: [
        {
          ref: 'pack/chain-shirt',
          name: 'Chain Shirt',
          weight: 20,
          costCp: 5000,
          requiresAttunement: false,
          isMagicalItem: false,
          hasEffects: false,
          description: null,
          armour: { type: 'medium', baseAc: 13, maxDexBonus: 2, stealthDisadvantage: false },
          weapon: null,
        },
        {
          ref: 'pack/shield',
          name: 'Shield',
          weight: 6,
          costCp: 1000,
          requiresAttunement: false,
          isMagicalItem: false,
          hasEffects: false,
          description: null,
          armour: { type: 'shield', baseAc: 2, maxDexBonus: null, stealthDisadvantage: false },
          weapon: null,
        },
      ],
      spells: [],
      features: [],
      effects: [],
      training: { armourTypes: ['medium', 'shield'], weaponCategories: [], weaponLimits: [], tools: [], languages: [] },
      speed: 30,
      useDetails: [],
      spellSlotMax: [],
    };

    const derived = deriveSheet(sheet);

    expect(derived.proficiencyBonus).toBe(3);
    expect(derived.armourClass).toBe(17);
    expect(derived.armourClassBase).toBe(17);
    expect(derived.initiative).toBe(2);
    expect(derived.speed).toBe(30);
    expect(derived.saves.find((entry) => entry.ability === 'STR')).toMatchObject({
      proficient: true,
      modifier: 6,
    });
    expect(derived.skills.find((entry) => entry.ref === 'my-homebrew/skyriding')).toMatchObject({
      proficient: true,
      expertise: true,
      modifier: 8,
    });
    expect(derived.passives.find((entry) => entry.ref === 'pack/perception')?.value).toBe(11);
    expect(derived.spellcasting).toEqual([
      {
        class: 'my-homebrew/star-priest',
        className: 'Star Priest',
        ability: 'WIS',
        saveDc: 12,
        attackBonus: 4,
      },
    ]);
  });

  it('adds a speed effect to the species base, below a manual override', () => {
    const sheet = basicSheet({
      speed: 30,
      effects: [effect({ speeds: [{ kind: 'walk', delta: 5 }] })],
    });

    expect(deriveSheet(sheet).speed).toBe(35);
    expect(deriveSheet(sheet).speedBase).toBe(35);
    const overridden = deriveSheet({
      ...sheet,
      character: {
        ...sheet.character,
        rules: { ...sheet.character.rules, speedOverride: 25 },
      },
    });
    expect(overridden.speed).toBe(25);
    expect(overridden.speedBase).toBe(35);
  });

  it('adds a movement mode to the walk speed and keeps the highest sense', () => {
    const sheet = basicSheet({
      speed: 30,
      effects: [
        effect({
          speeds: [
            { kind: 'walk', delta: 10 },
            { kind: 'fly', delta: 20 },
            { kind: 'climb', delta: 0 },
          ],
          senses: [{ kind: 'darkvision', rangeFeet: 60 }],
        }),
        effect({
          ref: 'test/effect-two',
          name: 'Second Effect',
          senses: [
            { kind: 'darkvision', rangeFeet: 120 },
            { kind: 'blindsight', rangeFeet: 30 },
          ],
        }),
      ],
    });

    const derived = deriveSheet(sheet);

    expect(derived.speeds).toEqual([
      { kind: 'walk', value: 40 },
      { kind: 'fly', value: 60 },
      { kind: 'climb', value: 40 },
    ]);
    expect(derived.senses).toEqual([
      { kind: 'darkvision', rangeFeet: 120 },
      { kind: 'blindsight', rangeFeet: 30 },
    ]);
  });

  it('keeps the derived armour class under a manual override', () => {
    const sheet = basicSheet();
    const base = deriveSheet(sheet).armourClass;
    const overridden = deriveSheet({
      ...sheet,
      character: {
        ...sheet.character,
        rules: { ...sheet.character.rules, armourClassOverride: base + 4 },
      },
    });

    expect(overridden.armourClass).toBe(base + 4);
    expect(overridden.armourClassBase).toBe(base);
  });

  it('moves ability scores, saves, skills and spell DC from an effect modifier', () => {
    const effects = [
      effect({
        abilityModifiers: [
          {
            ability: 'DEX',
            amount: 1,
            maxScore: 20,
            maxDelta: null,
            setsToPersonalMax: false,
          },
          {
            ability: 'WIS',
            amount: 1,
            maxScore: 20,
            maxDelta: null,
            setsToPersonalMax: false,
          },
        ],
      }),
    ];
    const sheet = basicSheet({
      effects,
      skills: [{ ref: 'my-homebrew/skyriding', name: 'Skyriding', ability: 'DEX' }],
      classes: [
        {
          ref: 'my-homebrew/star-priest',
          name: 'Star Priest',
          level: 1,
          hitDie: 8,
          spellcastingAbility: 'WIS',
          castingProgression: 'full',
        },
      ],
    });

    const derived = deriveSheet(sheet);

    expect(effectiveAbilityScore(sheet.character, 'DEX', effects)).toBe(17);
    expect(derived.saves.find((entry) => entry.ability === 'DEX')?.modifier).toBe(3);
    expect(derived.skills[0]).toMatchObject({ proficient: true, modifier: 6 });
    expect(derived.spellcasting[0]).toMatchObject({ saveDc: 13, attackBonus: 5 });
  });

  it('adds a roll modifier only to the scope it names', () => {
    const effects = [
      effect({
        rollModifiers: [
          {
            scope: 'ability_check',
            ability: null,
            kind: 'flat',
            amount: 1,
            dice: null,
            damageType: null,
            trigger: null,
            id: 0,
            limit: 'none',
            basis: null,
            multiplier: { numerator: 1, denominator: 1 },
            when: null,
          },
        ],
      }),
    ];

    expect(effectRollBonus(effects, ['attack_roll'], 'STR').modifier).toBe(0);
    expect(effectRollBonus(effects, ['ability_check'], 'STR').modifier).toBe(1);
  });

  it('reads advantage from an effect and cancels it against disadvantage', () => {
    const advantage = effect({
      rollModifiers: [
        {
          scope: 'initiative',
          ability: null,
          kind: 'advantage',
          amount: 0,
          dice: null,
          damageType: null,
          trigger: null,
          id: 0,
          limit: 'none',
          basis: null,
          multiplier: { numerator: 1, denominator: 1 },
          when: null,
        },
      ],
    });
    const disadvantage = effect({
      rollModifiers: [
        {
          scope: 'initiative',
          ability: null,
          kind: 'disadvantage',
          amount: 0,
          dice: null,
          damageType: null,
          trigger: null,
          id: 0,
          limit: 'none',
          basis: null,
          multiplier: { numerator: 1, denominator: 1 },
          when: null,
        },
      ],
    });

    expect(effectRollBonus([advantage], ['initiative'], null).mode).toBe('advantage');
    expect(effectRollBonus([advantage, disadvantage], ['initiative'], null).mode).toBe('normal');
    expect(criticalThreshold([effect({ critThreshold: 19 })])).toBe(19);
  });

  it('adds half the proficiency bonus only where the check lacks it (Jack of All Trades)', () => {
    const jack = effect({
      rollModifiers: [
        {
          scope: 'skill_check',
          ability: null,
          kind: 'proficiency',
          amount: 0,
          dice: null,
          damageType: null,
          trigger: null,
          id: 0,
          limit: 'none',
          basis: null,
          multiplier: { numerator: 1, denominator: 2 },
          when: { kind: 'not_proficient' },
        },
      ],
    });
    const sheet = basicSheet({
      effects: [jack],
      skills: [
        { ref: 'my-homebrew/stealth', name: 'Stealth', ability: 'DEX' },
        { ref: 'my-homebrew/arcana', name: 'Arcana', ability: 'INT' },
      ],
    });

    const derived = deriveSheet(sheet);
    const stealth = derived.skills.find((skill) => skill.ref === 'my-homebrew/stealth');
    const arcana = derived.skills.find((skill) => skill.ref === 'my-homebrew/arcana');

    // Level 5 gives a proficiency bonus of 3, so half of it is 1.
    expect(stealth?.modifier).toBe(abilityModifier(15) + 3);
    expect(arcana?.modifier).toBe(abilityModifier(10) + 1);
    // Initiative is an ability check treated as a skill check here, and the
    // save does not take it.
    expect(derived.initiativeProficient).toBe(false);
    expect(derived.initiative).toBe(abilityModifier(15) + 1);
    expect(derived.saves.find((save) => save.ability === 'DEX')?.modifier).toBe(
      abilityModifier(15),
    );
  });

  it('gives initiative the proficiency bonus once when Alert supplies it', () => {
    const alert = effect({
      rollModifiers: [rollModifier({ scope: 'initiative', kind: 'proficiency' })],
    });
    const jack = effect({
      rollModifiers: [
        rollModifier({
          scope: 'skill_check',
          kind: 'proficiency',
          multiplier: { numerator: 1, denominator: 2 },
          when: { kind: 'not_proficient' },
        }),
      ],
    });
    const derived = deriveSheet(basicSheet({ effects: [jack, alert] }));

    // Level 5, so Alert adds 3. Jack of All Trades sees a roll that already
    // adds proficiency and must not stack its half bonus on top.
    expect(derived.initiativeProficient).toBe(true);
    expect(derived.initiative).toBe(abilityModifier(15) + 3);
  });

  it('scales an ability or level basis by its fraction, and skips a conditional row without a context', () => {
    const context = {
      proficiencyBonus: 3,
      proficient: false,
      abilityScores: { STR: 17, DEX: 15, CON: 14, INT: 10, WIS: 13, CHA: 8 },
      level: 5,
    };
    const abilityBasis = effect({
      rollModifiers: [
        {
          scope: 'ability_check',
          ability: 'STR',
          kind: 'ability',
          amount: 0,
          dice: null,
          damageType: null,
          trigger: null,
          id: 0,
          limit: 'none',
          basis: 'STR',
          multiplier: { numerator: 1, denominator: 2 },
          when: null,
        },
      ],
    });
    const levelBasis = effect({
      rollModifiers: [
        {
          scope: 'ability_check',
          ability: null,
          kind: 'level',
          amount: 0,
          dice: null,
          damageType: null,
          trigger: null,
          id: 0,
          limit: 'none',
          basis: null,
          multiplier: { numerator: 1, denominator: 2 },
          when: null,
        },
      ],
    });

    expect(effectRollBonus([abilityBasis], ['ability_check'], 'STR', context).modifier).toBe(1);
    expect(effectRollBonus([levelBasis], ['ability_check'], 'STR', context).modifier).toBe(2);
    expect(effectRollBonus([abilityBasis], ['ability_check'], 'STR')).toEqual({
      modifier: 0,
      mode: 'normal',
      advantage: false,
      disadvantage: false,
      dice: [],
      notes: [],
      usedTurn: [],
      usedRest: [],
      rollTwice: false,
    });
  });

  it('applies a timed effect only while its active row is open', () => {
    const rage = effect({
      ref: 'test/rage',
      requiresActive: true,
      rollModifiers: [
        {
          scope: 'save',
          ability: 'STR',
          kind: 'advantage',
          amount: 0,
          dice: null,
          damageType: null,
          trigger: null,
          id: 0,
          limit: 'none',
          basis: null,
          multiplier: { numerator: 1, denominator: 1 },
          when: null,
        },
      ],
    });
    const open = basicSheet({
      effects: [rage],
      activeEffects: [
        {
          id: 1,
          spell: null,
          feature: null,
          item: null,
          effect: 'test/rage',
          name: 'Rage',
          durationKind: 'minutes',
          durationAmount: 1,
          remaining: 10,
          expiresOn: 'turn_end',
          concentration: false,
          note: null,
          startedRound: 0,
        },
      ],
    });
    const closed = basicSheet({ effects: [rage], activeEffects: [] });

    expect(effectRollBonus(liveEffects(open), ['save'], 'STR').mode).toBe('advantage');
    expect(effectRollBonus(liveEffects(closed), ['save'], 'STR').mode).toBe('normal');
  });

  it('takes the best unarmored formula, and ignores it in body armour', () => {
    const monk = effect({
      armourClass: {
        kind: 'formula',
        base: 10,
        abilities: ['DEX', 'WIS'],
        requiresNoArmour: true,
        requiresNoShield: true,
        requiresNoHeavyArmour: false,
      },
    });
    const sheet = basicSheet({ effects: [monk] });

    // DEX 15 (+2) and WIS 13 (+1) beat the unarmored default of 12.
    expect(deriveSheet(sheet).armourClass).toBe(13);

    const armoured = deriveSheet({
      ...sheet,
      character: {
        ...sheet.character,
        items: [{ item: 'pack/chain-shirt', quantity: 1, equipped: true, attuned: false }],
      },
      items: [armourItem('pack/chain-shirt', 'medium', 13, 2)],
    });
    expect(armoured.armourClass).toBe(15);
  });

  it('adds a flat AC bonus and honours each formula shield gate', () => {
    const shieldSpell = effect({
      armourClass: {
        kind: 'bonus',
        base: 5,
        abilities: [],
        requiresNoArmour: false,
        requiresNoShield: false,
        requiresNoHeavyArmour: false,
      },
    });
    expect(deriveSheet(basicSheet({ effects: [shieldSpell] })).armourClass).toBe(17);

    const monk = effect({
      armourClass: {
        kind: 'formula',
        base: 10,
        abilities: ['DEX', 'WIS'],
        requiresNoArmour: true,
        requiresNoShield: true,
        requiresNoHeavyArmour: false,
      },
    });
    const barbarian = effect({
      armourClass: {
        kind: 'formula',
        base: 10,
        abilities: ['DEX', 'CON'],
        requiresNoArmour: true,
        requiresNoShield: false,
        requiresNoHeavyArmour: false,
      },
    });
    const withShield = basicSheet({
      effects: [monk, barbarian],
      character: {
        ...characterFixture,
        items: [{ item: 'pack/shield', quantity: 1, equipped: true, attuned: false }],
      },
      items: [armourItem('pack/shield', 'shield', 2, null)],
    });

    // Barbarian 10 + DEX 2 + CON 2 = 14 and keeps the shield's +2; the Monk
    // formula is skipped because a shield is wielded.
    expect(deriveSheet(withShield).armourClass).toBe(16);
  });

  it('spends a turn-limited rider once per turn', () => {
    const rider = effect({
      rollModifiers: [
        rollModifier({ id: 7, scope: 'weapon_damage', kind: 'flat', amount: 2, limit: 'turn' }),
      ],
    });

    const first = effectRollBonus([rider], ['weapon_damage'], 'STR');
    expect(first.modifier).toBe(2);
    expect(first.usedTurn).toEqual([7]);

    const second = effectRollBonus([rider], ['weapon_damage'], 'STR', undefined, {
      turn: new Set([7]),
      rest: new Set(),
    });
    expect(second.modifier).toBe(0);
    expect(second.usedTurn).toEqual([]);
  });

  it('marks a save proficient when a live effect grants it', () => {
    const sheet = basicSheet({
      effects: [effect({ saveProficiencies: ['WIS'] })],
    });

    expect(deriveSheet(sheet).saves.find((save) => save.ability === 'WIS')?.proficient).toBe(
      true,
    );
  });

  it('adds a spell save DC and attack bonus from a live effect', () => {
    const effects = [
      effect({
        rollModifiers: [
          rollModifier({ scope: 'spell_save_dc', kind: 'flat', amount: 1 }),
          rollModifier({ scope: 'spell_attack', kind: 'flat', amount: 2 }),
        ],
      }),
    ];
    const sheet = basicSheet({
      effects,
      classes: [
        {
          ref: 'test/mage',
          name: 'Mage',
          level: 1,
          hitDie: 6,
          spellcastingAbility: 'INT',
          castingProgression: 'full',
        },
      ],
    });

    const casting = deriveSheet(sheet).spellcasting[0];
    // Character level 5 gives PB 3; INT 10 is +0.
    expect(casting.saveDc).toBe(8 + 3 + 1);
    expect(casting.attackBonus).toBe(3 + 2);
  });

  it('adds a feat ability choice to the score and respects the cap', () => {
    const choice = {
      feature: 'test/ritual-caster',
      choiceKey: 'ability',
      pickNo: 1,
      payload: { ability: 'STR' as const },
      bonus: 1,
    };
    expect(
      effectiveAbilityScore(
        {
          ...characterFixture,
          backgroundAsi: [],
          asiBonuses: [],
          featureChoices: [choice],
        },
        'STR',
      ),
    ).toBe(16);

    const capped = {
      ...characterFixture,
      backgroundAsi: [],
      asiBonuses: [],
      abilities: characterFixture.abilities.map((entry) =>
        entry.ability === 'STR' ? { ...entry, base: 20 } : entry,
      ),
      featureChoices: [choice],
    };
    expect(effectiveAbilityScore(capped, 'STR')).toBe(20);
    expect(
      effectiveAbilityScore({ ...capped, featureChoices: [{ ...choice, bonusMax: 30 }] }, 'STR'),
    ).toBe(21);
  });
});

describe('spell speeds and armour class', () => {
  const walk = (speedDelta: number, multiplier = 1) =>
    effect({ speeds: [{ kind: 'walk', delta: speedDelta, multiplier }] });

  it('doubles the speed after the flat bonuses', () => {
    expect(speedWithEffects(30, [walk(10), walk(0, 2)])).toBe(80);
  });

  it('reads a fixed mode as its own number, and the rest from the speed', () => {
    const speeds = speedsWithEffects(30, [
      walk(0, 2),
      effect({ speeds: [{ kind: 'fly', delta: 0, fixed: 60 }] }),
      effect({ speeds: [{ kind: 'climb', delta: 0 }] }),
    ]);

    expect(speeds).toEqual([
      { kind: 'walk', value: 60 },
      { kind: 'fly', value: 60 },
      { kind: 'climb', value: 60 },
    ]);
  });

  it('raises a low armour class to the minimum and leaves a high one', () => {
    const bark = (base: number) =>
      effect({
        armourClass: {
          kind: 'minimum', base, abilities: [],
          requiresNoArmour: false, requiresNoShield: false, requiresNoHeavyArmour: false,
        },
      });
    const sheet = basicSheet();
    const plain = deriveSheet(sheet).armourClassBase;

    expect(deriveSheet({ ...sheet, effects: [bark(plain + 5)] }).armourClassBase).toBe(plain + 5);
    expect(deriveSheet({ ...sheet, effects: [bark(1)] }).armourClassBase).toBe(plain);
  });
});

describe('exhaustion', () => {
  it('takes 5 feet of speed for each level, never below 0', () => {
    const tired = (severity: number) =>
      basicSheet({
        speed: 30,
        conditions: [{ condition: 'exhaustion', remainingRounds: null, severity }],
      });
    expect(deriveSheet(tired(2)).speed).toBe(20);
    expect(deriveSheet(tired(6)).speed).toBe(0);
  });
});
