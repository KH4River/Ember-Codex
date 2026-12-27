import { EN } from '../i18n/en';
import { text, translate, type DisplayText } from '../i18n/messages';
import type { Character } from '../models/Character';
import type { AbilityCode } from '../models/ContentPack';
import type {
  ActionDetail,
  ActionStep,
  SheetClassContent,
  SheetEffect,
  SheetItemContent,
  SheetSpellContent,
  SheetWeaponContent,
} from '../models/Sheet';
import { actionNeedsRow, actionProducesRoll, deriveActions, mitigationFlat, rerollBonus, spellCastAt } from './actions';
import type { ActionInput } from './actions';
import { emptyCharacter } from './emptyCharacter';
import { sheetEffect } from '../testing/sheet-fixture';

function render(value: DisplayText): string {
  return value
    .map((part) => (part.kind === 'text' ? part.text : translate(EN, part.message)))
    .join(' ');
}

/** The derived panel: standard actions, the unarmed strike and one attack per
 *  equipped weapon, read from the weapon's own fields. */

const ALL_CATEGORIES = {
  armourTypes: [],
  weaponCategories: [
    'simple_melee',
    'simple_ranged',
    'martial_melee',
    'martial_ranged',
  ] as const,
  weaponLimits: [],
  tools: [],
  languages: [],
};

function character(overrides: Partial<Character> = {}): Character {
  return {
    ...emptyCharacter('8b1f0000-0000-4000-8000-0000000000cc', 'Tester'),
    classes: [{ class: 'test/fighter', level: 1, subclass: null }],
    abilities: [
      { ability: 'STR', base: 16, proficient: false },
      { ability: 'DEX', base: 18, proficient: false },
      { ability: 'CON', base: 12, proficient: false },
      { ability: 'INT', base: 10, proficient: false },
      { ability: 'WIS', base: 10, proficient: false },
      { ability: 'CHA', base: 8, proficient: false },
    ],
    ...overrides,
  };
}

function weapon(overrides: Partial<SheetWeaponContent> = {}): SheetWeaponContent {
  return {
    category: 'martial_melee',
    damageDice: '1d8',
    damageType: 'slashing',
    versatileDice: null,
    masteryProperty: null,
    properties: [],
    attackBonus: 0,
    damageBonus: 0,
    ammunition: null,
    thrownRange: null,
    range: { normal: 5, long: null },
    ...overrides,
  };
}

function item(
  ref: string,
  name: string,
  overrides: Partial<SheetItemContent> = {},
): SheetItemContent {
  return {
    ref,
    name,
    weight: 1,
    costCp: 0,
    requiresAttunement: false,
    isMagicalItem: false,
    hasEffects: false,
    description: null,
    armour: null,
    weapon: weapon(),
    ...overrides,
  };
}

function spell(overrides: Partial<SheetSpellContent> = {}): SheetSpellContent {
  return {
    ref: 'test/spell',
    name: 'Spell',
    level: 1,
    school: 'evocation',
    ritual: false,
    concentration: false,
    castingTime: '1 action',
    range: '60 feet',
    duration: 'Instantaneous',
    durationRounds: null,
    components: 'V, S',
    description: null,
    classRef: 'test/mage',
    prepared: true,
    inSpellbook: false,
    granted: false,
    attack: null,
    save: null,
    damage: [],
    heal: null,
    scaling: [],
    ...overrides,
  };
}

function mage(overrides: Partial<SheetClassContent> = {}): SheetClassContent {
  return {
    ref: 'test/mage',
    name: 'Mage',
    level: 1,
    hitDie: 6,
    spellcastingAbility: 'INT',
    castingProgression: 'full',
    ...overrides,
  };
}

function carrying(owner: Character, ...refs: string[]): Character {
  return {
    ...owner,
    items: refs.map((ref) => ({ item: ref, quantity: 1, equipped: true, attuned: false })),
  };
}

function input(overrides: Partial<ActionInput> = {}): ActionInput {
  return {
    character: character(),
    items: [],
    spells: [],
    classes: [],
    training: { ...ALL_CATEGORIES, weaponCategories: [...ALL_CATEGORIES.weaponCategories] },
    attackCounts: [],
    proficiencyBonus: 2,
    ...overrides,
  };
}

function actionFor(derived: ReturnType<typeof deriveActions>, key: string) {
  const action = derived.find((entry) => entry.ref === key);
  if (action === undefined) throw new Error(`no action at ${key}`);
  return action;
}

describe('derived actions', () => {
  it('gives every character the standard actions and the unarmed strike', () => {
    const derived = deriveActions(input());

    expect(derived.filter((entry) => entry.group === 'standard').map((entry) => entry.key)).toEqual([
      'dash',
      'disengage',
      'dodge',
      'help',
      'hide',
      'influence',
      'ready',
      'search',
      'study',
      'utilize',
      'opportunity',
    ]);

    const unarmed = actionFor(derived, 'core/unarmed-strike');
    expect(unarmed.steps[0]).toMatchObject({
      kind: 'attack',
      ability: 'STR',
      proficiency: 'weapon',
      damage: [{ dice: '1', type: 'bludgeoning' }],
      damageBonus: 3,
    });
    expect(render(unarmed.steps[1].label)).toContain('DC 13');
    expect(render(unarmed.steps[2].label)).toContain('DC 13');
  });

  it('uses the best martial die a class grants', () => {
    const derived = deriveActions(input({ classes: [mage({ martialDie: 8 })] }));
    const unarmed = actionFor(derived, 'core/unarmed-strike');

    expect(unarmed.steps[0].damage).toEqual([{ dice: '1d8', type: 'bludgeoning' }]);
  });

  it('derives a weapon attack with the ability, proficiency and damage the rules name', () => {
    const owner = carrying(character(), 'pack/longsword');
    const derived = deriveActions(
      input({ character: owner, items: [item('pack/longsword', 'Longsword')] }),
    );

    expect(actionFor(derived, 'weapon:pack/longsword').steps[0]).toMatchObject({
      ability: 'STR',
      proficiency: 'weapon',
      damage: [{ dice: '1d8', type: 'slashing' }],
      damageBonus: 3,
    });
  });

  it('still attacks without the proficiency bonus when the category is untrained', () => {
    const owner = carrying(character(), 'pack/longsword');
    const derived = deriveActions(
      input({
        character: owner,
        items: [item('pack/longsword', 'Longsword')],
        training: { armourTypes: [], weaponCategories: [], weaponLimits: [], tools: [], languages: [] },
      }),
    );

    expect(actionFor(derived, 'weapon:pack/longsword').steps[0]).toMatchObject({
      proficiency: 'none',
      bonus: 0,
    });
  });

  describe('a category the class trains only for weapons with a property', () => {
    const limited = {
      armourTypes: [],
      weaponCategories: [],
      weaponLimits: [{ category: 'martial_melee' as const, properties: ['light' as const] }],
      tools: [],
      languages: [],
    };

    function proficiencyOf(ref: string, overrides: Partial<SheetWeaponContent>): string {
      const derived = deriveActions(
        input({
          character: carrying(character(), ref),
          items: [item(ref, 'Weapon', { weapon: weapon(overrides) })],
          training: limited,
        }),
      );
      return (actionFor(derived, `weapon:${ref}`).steps[0] as { proficiency: string }).proficiency;
    }

    it('trains a weapon that has the property', () => {
      expect(proficiencyOf('pack/shortsword', { properties: ['light'] })).toBe('weapon');
    });

    it('leaves a weapon without the property untrained', () => {
      expect(proficiencyOf('pack/longsword', { properties: ['versatile'] })).toBe('none');
    });

    it('trains a weapon in a category the class has in full whatever its properties', () => {
      const full = { ...limited, weaponCategories: ['martial_melee' as const] };
      const derived = deriveActions(
        input({
          character: carrying(character(), 'pack/longsword'),
          items: [item('pack/longsword', 'Longsword', { weapon: weapon({ properties: ['versatile'] }) })],
          training: full,
        }),
      );
      expect(actionFor(derived, 'weapon:pack/longsword').steps[0]).toMatchObject({
        proficiency: 'weapon',
      });
    });
  });

  const abilityCases: {
    property: string;
    overrides: Partial<SheetWeaponContent>;
    ability: AbilityCode;
  }[] = [
    { property: 'finesse', overrides: { properties: ['finesse'] }, ability: 'DEX' },
    { property: 'ranged', overrides: { category: 'martial_ranged' }, ability: 'DEX' },
    { property: 'default', overrides: {}, ability: 'STR' },
    { property: 'thrown melee', overrides: { properties: ['thrown'] }, ability: 'STR' },
  ];

  it.each(abilityCases)('uses the $property modifier', ({ overrides, ability }) => {
    const owner = carrying(character(), 'pack/weapon');
    const derived = deriveActions(
      input({
        character: owner,
        items: [item('pack/weapon', 'Weapon', { weapon: weapon(overrides) })],
      }),
    );

    expect(actionFor(derived, 'weapon:pack/weapon').steps[0].ability).toBe(ability);
  });

  it('offers the versatile dice as a second attack', () => {
    const owner = carrying(character(), 'pack/longsword');
    const derived = deriveActions(
      input({
        character: owner,
        items: [
          item('pack/longsword', 'Longsword', { weapon: weapon({ versatileDice: '1d10' }) }),
        ],
      }),
    );

    const longsword = actionFor(derived, 'weapon:pack/longsword');
    expect(longsword.steps).toHaveLength(2);
    expect(render(longsword.steps[1].label)).toBe('Two-handed');
    expect(longsword.steps[1]).toMatchObject({
      damage: [{ dice: '1d10', type: 'slashing' }],
    });
  });

  it('adds the mastery note only when the character picked that weapon', () => {
    const weaponRow = weapon({ masteryProperty: 'sap' });
    const items = [item('pack/longsword', 'Longsword', { weapon: weaponRow })];

    const unpicked = deriveActions(
      input({ character: carrying(character(), 'pack/longsword'), items }),
    );
    expect(actionFor(unpicked, 'weapon:pack/longsword').note).toBeNull();

    const picked = carrying(
      character({
        grantPicks: [
          {
            class: 'test/fighter',
            level: 1,
            kind: 'weapon_mastery',
            pickNo: 1,
            feat: null,
            item: 'pack/longsword',
          },
        ],
      }),
      'pack/longsword',
    );
    const derived = deriveActions(input({ character: picked, items }));
    const pickedNote = actionFor(derived, 'weapon:pack/longsword').note;
    expect(pickedNote === null ? '' : render(pickedNote)).toContain('Sap');
  });

  it('gives the Topple save DC from the attack ability and proficiency', () => {
    const weaponRow = weapon({ masteryProperty: 'topple' });
    const items = [item('pack/maul', 'Maul', { weapon: weaponRow })];
    const picked = carrying(
      character({
        grantPicks: [
          {
            class: 'test/fighter',
            level: 1,
            kind: 'weapon_mastery',
            pickNo: 1,
            feat: null,
            item: 'pack/maul',
          },
        ],
      }),
      'pack/maul',
    );
    const derived = deriveActions(input({ character: picked, items }));
    const note = actionFor(derived, 'weapon:pack/maul').note;

    // STR 16 (+3) with proficiency +2: 8 + 3 + 2.
    expect(note === null ? '' : render(note)).toContain('DC 13');
  });

  it('notes a thrown range beside the melee reach', () => {
    const thrown = weapon({
      properties: ['thrown'],
      range: { normal: 5, long: null },
      thrownRange: { normal: 20, long: 60 },
    });
    const items = [item('pack/dagger', 'Dagger', { weapon: thrown })];
    const derived = deriveActions(
      input({ character: carrying(character(), 'pack/dagger'), items }),
    );
    const note = actionFor(derived, 'weapon:pack/dagger').note;
    expect(note === null ? '' : render(note)).toContain('20/60');
  });

  it('uses the thrown range when the pack declares no range', () => {
    const onlyThrown = weapon({
      properties: ['thrown'],
      range: null,
      thrownRange: { normal: 20, long: 60 },
    });
    const items = [item('pack/dagger', 'Dagger', { weapon: onlyThrown })];
    const derived = deriveActions(
      input({ character: carrying(character(), 'pack/dagger'), items }),
    );
    expect(actionFor(derived, 'weapon:pack/dagger').range).toEqual({
      normal: 20,
      long: 60,
    });
  });

  it('gives a second light weapon the off-hand action without the ability modifier', () => {
    const owner = carrying(character(), 'pack/dagger', 'pack/shortsword');
    const light = weapon({ properties: ['light', 'finesse'], damageDice: '1d4' });
    const derived = deriveActions(
      input({
        character: owner,
        items: [
          item('pack/dagger', 'Dagger', { weapon: light }),
          item('pack/shortsword', 'Shortsword', { weapon: light }),
        ],
      }),
    );

    const offHand = actionFor(derived, 'offhand:pack/shortsword');
    expect(offHand.activation).toBe('bonus_action');
    expect(offHand.steps[0].damageBonus).toBe(0);
  });

  it('adds the ability modifier to the extra attack with Two-Weapon Fighting', () => {
    const light = weapon({ properties: ['light', 'finesse'], damageDice: '1d4' });
    const derived = deriveActions(
      input({
        character: carrying(character(), 'pack/dagger', 'pack/shortsword'),
        items: [
          item('pack/dagger', 'Dagger', { weapon: light }),
          item('pack/shortsword', 'Shortsword', { weapon: light }),
        ],
        effects: [sheetEffect({ weaponStyle: { offHandModifier: true } })],
      }),
    );

    expect(actionFor(derived, 'offhand:pack/shortsword').steps[0].damageBonus).toBe(4);
  });

  describe('which light weapon makes the extra attack', () => {
    const light = weapon({ properties: ['light', 'finesse'], damageDice: '1d4' });
    const items = [
      item('pack/dagger', 'Dagger', { weapon: light }),
      item('pack/shortsword', 'Shortsword', { weapon: light }),
    ];

    function offHands(owner: Character): string[] {
      return deriveActions(input({ character: owner, items }))
        .map((action) => action.ref)
        .filter((ref) => ref.startsWith('offhand:'));
    }

    it('offers it with either of two', () => {
      expect(offHands(carrying(character(), 'pack/dagger', 'pack/shortsword'))).toEqual([
        'offhand:pack/dagger',
        'offhand:pack/shortsword',
      ]);
    });

    it('offers it with a pair of the same weapon', () => {
      const owner = carrying(character(), 'pack/dagger');
      const pair = { ...owner, items: owner.items.map((entry) => ({ ...entry, quantity: 2 })) };
      expect(offHands(pair)).toEqual(['offhand:pack/dagger']);
    });

    it('does not offer it with one', () => {
      expect(offHands(carrying(character(), 'pack/dagger'))).toEqual([]);
    });
  });

  describe('the off-hand attack shows its weapon mastery', () => {
    const lines: Record<string, string> = {
      nick: 'Nick: The extra Light attack is part of the Attack action',
      vex: 'Vex:',
      slow: 'Slow:',
      sap: 'Sap:',
      topple: 'Topple: On a hit, the target makes a Constitution save against DC 14',
      push: 'Push:',
      cleave: 'Cleave:',
      graze: 'Graze:',
    };

    function offHandFor(property: keyof typeof lines, pickMastery: boolean) {
      const owner = carrying(
        character({
          grantPicks: pickMastery
            ? [
                {
                  class: 'test/fighter',
                  level: 1,
                  kind: 'weapon_mastery',
                  pickNo: 1,
                  feat: null,
                  item: 'pack/scimitar',
                },
              ]
            : [],
        }),
        'pack/dagger',
        'pack/scimitar',
      );
      const light = weapon({ properties: ['light', 'finesse'], damageDice: '1d4' });
      const derived = deriveActions(
        input({
          character: owner,
          items: [
            item('pack/dagger', 'Dagger', { weapon: light }),
            item('pack/scimitar', 'Scimitar', {
              weapon: { ...light, masteryProperty: property as 'nick' },
            }),
          ],
        }),
      );
      return actionFor(derived, 'offhand:pack/scimitar');
    }

    for (const property of Object.keys(lines)) {
      it(`reads ${property} after the damage rule`, () => {
        const note = render(offHandFor(property, true).note ?? []);
        expect(note).toContain('The off-hand attack adds no ability modifier');
        expect(note).toContain(lines[property]);
      });
    }

    it('shows no mastery line when the weapon was not picked', () => {
      const note = render(offHandFor('nick', false).note ?? []);
      expect(note).not.toContain('Nick');
    });
  });

  describe('Martial Arts', () => {
    const monkClass = mage({ ref: 'test/monk', name: 'Monk', martialDie: 6 });
    const dexterous = character({
      abilities: [
        { ability: 'STR', base: 10, proficient: false },
        { ability: 'DEX', base: 18, proficient: false },
        { ability: 'CON', base: 12, proficient: false },
        { ability: 'INT', base: 10, proficient: false },
        { ability: 'WIS', base: 10, proficient: false },
        { ability: 'CHA', base: 8, proficient: false },
      ],
    });
    const strong = character({
      abilities: [
        { ability: 'STR', base: 18, proficient: false },
        { ability: 'DEX', base: 10, proficient: false },
        { ability: 'CON', base: 12, proficient: false },
        { ability: 'INT', base: 10, proficient: false },
        { ability: 'WIS', base: 10, proficient: false },
        { ability: 'CHA', base: 8, proficient: false },
      ],
    });
    const quarterstaff = item('pack/staff', 'Quarterstaff', {
      weapon: weapon({
        category: 'simple_melee',
        damageDice: '1d6',
        versatileDice: '1d8',
        damageType: 'bludgeoning',
      }),
    });

    it('uses Dexterity for the Unarmed Strike and its save DC when it is higher', () => {
      const unarmed = actionFor(
        deriveActions(input({ character: dexterous, classes: [monkClass] })),
        'core/unarmed-strike',
      );
      expect(unarmed.steps[0]).toMatchObject({ ability: 'DEX', damageBonus: 4 });
      expect(render(unarmed.steps[1].label)).toContain('DC 14');
    });

    it('keeps Strength for the Unarmed Strike when it is higher', () => {
      const unarmed = actionFor(
        deriveActions(input({ character: strong, classes: [monkClass] })),
        'core/unarmed-strike',
      );
      expect(unarmed.steps[0]).toMatchObject({ ability: 'STR', damageBonus: 4 });
    });

    it('uses Dexterity for a Monk weapon and the die when it is larger', () => {
      const staff = actionFor(
        deriveActions(
          input({
            character: carrying(dexterous, 'pack/staff'),
            items: [quarterstaff],
            classes: [monkClass],
          }),
        ),
        'weapon:pack/staff',
      );
      expect(staff.steps[0]).toMatchObject({
        ability: 'DEX',
        damageBonus: 4,
        damage: [{ dice: '1d6', type: 'bludgeoning' }],
      });
      expect(staff.steps[1].damage).toEqual([{ dice: '1d8', type: 'bludgeoning' }]);
    });

    it('rolls a larger Martial Arts die in place of the weapon die', () => {
      const dagger = item('pack/club', 'Club', {
        weapon: weapon({ category: 'simple_melee', damageDice: '1d4' }),
      });
      const club = actionFor(
        deriveActions(
          input({
            character: carrying(dexterous, 'pack/club'),
            items: [dagger],
            classes: [mage({ ref: 'test/monk', martialDie: 8 })],
          }),
        ),
        'weapon:pack/club',
      );
      expect(club.steps[0].damage?.[0].dice).toBe('1d8');
    });

    it('keeps Strength for a Monk weapon when it is higher', () => {
      const staff = actionFor(
        deriveActions(
          input({
            character: carrying(strong, 'pack/staff'),
            items: [quarterstaff],
            classes: [monkClass],
          }),
        ),
        'weapon:pack/staff',
      );
      expect(staff.steps[0]).toMatchObject({ ability: 'STR', damageBonus: 4 });
    });

    it('leaves a non-Monk untouched', () => {
      const derived = deriveActions(
        input({ character: carrying(dexterous, 'pack/staff'), items: [quarterstaff] }),
      );
      expect(actionFor(derived, 'weapon:pack/staff').steps[0]).toMatchObject({
        ability: 'STR',
        damageBonus: 0,
        damage: [{ dice: '1d6', type: 'bludgeoning' }],
      });
      expect(actionFor(derived, 'core/unarmed-strike').steps[0]).toMatchObject({
        ability: 'STR',
        damageBonus: 0,
      });
    });

    it('does not apply while wielding a weapon that is not a Monk weapon', () => {
      const longsword = item('pack/longsword', 'Longsword');
      const derived = deriveActions(
        input({
          character: carrying(dexterous, 'pack/longsword'),
          items: [longsword],
          classes: [monkClass],
        }),
      );
      expect(actionFor(derived, 'weapon:pack/longsword').steps[0]).toMatchObject({ ability: 'STR' });
      expect(actionFor(derived, 'core/unarmed-strike').steps[0]).toMatchObject({
        ability: 'STR',
        damage: [{ dice: '1', type: 'bludgeoning' }],
      });
    });

    it('does not apply while wearing armour', () => {
      const mail = item('pack/mail', 'Chain Mail', {
        weapon: null,
        armour: { type: 'heavy', baseAc: 16, maxDexBonus: 0, stealthDisadvantage: true },
      });
      const unarmed = actionFor(
        deriveActions(
          input({
            character: carrying(dexterous, 'pack/mail'),
            items: [mail],
            classes: [monkClass],
          }),
        ),
        'core/unarmed-strike',
      );
      expect(unarmed.steps[0]).toMatchObject({ ability: 'STR' });
    });
  });

  it('takes the highest single-class attack count', () => {
    const owner = character({
      classes: [
        { class: 'test/fighter', level: 5, subclass: null },
        { class: 'test/monk', level: 5, subclass: null },
      ],
    });
    const derived = deriveActions(
      input({
        character: carrying(owner, 'pack/longsword'),
        items: [item('pack/longsword', 'Longsword')],
        attackCounts: [
          { class: 'test/fighter', level: 1, attacks: 1 },
          { class: 'test/fighter', level: 5, attacks: 2 },
          { class: 'test/monk', level: 5, attacks: 2 },
        ],
      }),
    );

    expect(actionFor(derived, 'weapon:pack/longsword').attacks).toBe(2);
  });

  it('keeps the attack count at one when the class level has not reached the table row', () => {
    const owner = character({ classes: [{ class: 'test/fighter', level: 4, subclass: null }] });
    const derived = deriveActions(
      input({
        character: owner,
        attackCounts: [{ class: 'test/fighter', level: 5, attacks: 2 }],
      }),
    );

    expect(actionFor(derived, 'core/unarmed-strike').attacks).toBe(1);
  });

  it('derives a spell attack that adds the proficiency bonus unconditionally', () => {
    const derived = deriveActions(
      input({
        classes: [mage()],
        spells: [
          spell({
            attack: { ability: null, bonus: 0 },
            damage: [{ dice: '1d10', type: 'fire' }],
          }),
        ],
      }),
    );

    const bolt = actionFor(derived, 'spell:test/spell:test/mage');
    expect(bolt.steps[0]).toMatchObject({
      kind: 'attack',
      ability: 'INT',
      proficiency: 'spell',
      damage: [{ dice: '1d10', type: 'fire' }],
    });
    expect(bolt.costs[0]).toMatchObject({
      kind: 'spell_slot',
      level: 1,
      pool: 'spellcasting',
    });
  });

  it('gives a concentration spell the round count stored for it', () => {
    const derived = deriveActions(
      input({
        classes: [mage()],
        spells: [
          spell({
            concentration: true,
            duration: 'Concentration, up to 1 minute',
            durationRounds: 10,
          }),
        ],
      }),
    );

    const cast = actionFor(derived, 'spell:test/spell:test/mage');
    const effect = cast.steps.find((step) => step.concentration);
    expect(effect?.duration).toEqual({
      kind: 'rounds',
      amount: 10,
      expiresOn: 'turn_end',
    });
  });

  it('leaves nothing to concentrate on for an instantaneous spell', () => {
    const derived = deriveActions(
      input({
        classes: [mage()],
        spells: [spell({ concentration: true, duration: 'Instantaneous' })],
      }),
    );

    const cast = actionFor(derived, 'spell:test/spell:test/mage');
    expect(cast.steps.some((step) => step.concentration)).toBe(false);
  });

  it('starts the effect a spell carries instead of a bare concentration note', () => {
    const ward: SheetEffect = {
      ref: 'test/ward',
      source: 'test/spell',
      name: 'Ward',
      speeds: [],
      senses: [],
      abilityModifiers: [],
      armourClass: {
        kind: 'bonus',
        base: 5,
        abilities: [],
        requiresNoArmour: false,
        requiresNoShield: false,
        requiresNoHeavyArmour: false,
      },
      rollModifiers: [],
      requiresActive: true,
      critThreshold: null,
      weaponProperties: [],
      conditionModifiers: [],
      damageModifiers: [],
      saveProficiencies: [],
      actionOverrides: [],
      extraActions: 0,
      hpMaxBonus: 0,
      recharge: null,
    };
    const derived = deriveActions(
      input({
        classes: [mage()],
        spells: [spell({ name: 'Shield', duration: '1 round', durationRounds: 1 })],
        effects: [ward],
      }),
    );

    const cast = actionFor(derived, 'spell:test/spell:test/mage');
    expect(cast.steps).toEqual([
      expect.objectContaining({
        kind: 'apply_effect',
        effect: 'test/ward',
        duration: { kind: 'rounds', amount: 1, expiresOn: 'turn_end' },
        concentration: false,
      }),
    ]);
  });

  it('asks whether an effect lands on the caster only for a spell that can leave them', () => {
    const ward: SheetEffect = {
      ref: 'test/ward',
      source: 'test/spell',
      name: 'Ward',
      speeds: [],
      senses: [],
      abilityModifiers: [],
      armourClass: null,
      rollModifiers: [],
      requiresActive: true,
      critThreshold: null,
      weaponProperties: [],
      conditionModifiers: [],
      damageModifiers: [],
      saveProficiencies: [],
      actionOverrides: [],
      extraActions: 0,
      hpMaxBonus: 0,
      recharge: null,
    };
    const askedFor = (range: string) => {
      const derived = deriveActions(
        input({ classes: [mage()], spells: [spell({ range })], effects: [ward] }),
      );
      return actionFor(derived, 'spell:test/spell:test/mage').steps[0].askOnSelf ?? false;
    };

    expect(askedFor('Touch')).toBe(true);
    expect(askedFor('30 feet')).toBe(true);
    expect(askedFor('Self')).toBe(false);
    expect(askedFor('Lanzador')).toBe(false);
    expect(askedFor('Self (15-foot cone)')).toBe(false);
  });

  it('adds the spellcasting modifier to damage that asks for it, at any slot', () => {
    const force = (dice: string) => [{ dice, type: 'force' }];
    const derived = deriveActions(
      input({
        character: character({ abilities: [{ ability: 'INT', base: 16, proficient: false }] }),
        classes: [mage()],
        spells: [
          spell({
            attack: { ability: null, bonus: 0 },
            damage: force('1d8 + MOD'),
            scaling: [{ level: 2, damage: force('2d8 + MOD'), heal: null, note: null }],
          }),
        ],
      }),
    );

    const cast = actionFor(derived, 'spell:test/spell:test/mage');
    const upcast = spellCastAt(cast, 2);

    expect(cast.steps[0]).toMatchObject({ damage: force('1d8'), damageBonus: 3 });
    expect(upcast.steps[0]).toMatchObject({ damage: force('2d8'), damageBonus: 3 });
  });

  it('keeps damage dealt on its own out of the cast, and grows it with the slot', () => {
    const cold = (appears: string, crossed: string) => [
      { dice: appears, type: 'cold' },
      { dice: crossed, type: 'cold', separate: true },
    ];
    const derived = deriveActions(
      input({
        classes: [mage()],
        spells: [
          spell({
            damage: cold('10d6', '5d6'),
            scaling: [{ level: 2, damage: cold('12d6', '6d6'), heal: null, note: null }],
          }),
        ],
      }),
    );

    const cast = actionFor(derived, 'spell:test/spell:test/mage');
    const upcast = spellCastAt(cast, 2);
    const dice = (steps: readonly ActionStep[]) =>
      steps.flatMap((step) => step.damage.map((damage) => damage.dice));

    expect(dice(cast.steps)).toEqual(['10d6']);
    expect(cast.separateDamage?.damage.map((damage) => damage.dice)).toEqual(['5d6']);
    expect(dice(upcast.steps)).toEqual(['12d6']);
    expect(upcast.separateDamage?.damage.map((damage) => damage.dice)).toEqual(['6d6']);
  });

  it('adds the spellcasting modifier to healing that asks for it, at any slot', () => {
    const derived = deriveActions(
      input({
        character: character({ abilities: [{ ability: 'INT', base: 16, proficient: false }] }),
        classes: [mage()],
        spells: [
          spell({
            heal: '2d8 + MOD',
            scaling: [{ level: 2, damage: [], heal: '4d8 + MOD', note: null }],
          }),
        ],
      }),
    );

    const cast = actionFor(derived, 'spell:test/spell:test/mage');

    expect(cast.steps[0]).toMatchObject({ kind: 'heal', dice: '2d8', damageBonus: 3 });
    expect(spellCastAt(cast, 2).steps[0]).toMatchObject({ dice: '4d8', damageBonus: 3 });
  });

  it('asks whom a heal lands on, unless the spell only reaches its caster', () => {
    const healFor = (range: string) => {
      const derived = deriveActions(
        input({ classes: [mage()], spells: [spell({ heal: '2d8', range })] }),
      );
      return actionFor(derived, 'spell:test/spell:test/mage').steps[0];
    };

    expect(healFor('Touch')).toMatchObject({ healsSelf: true, askOnSelf: true });
    expect(healFor('Self')).toMatchObject({ healsSelf: true, askOnSelf: false });
  });

  it('marks temporary hit points, at any slot', () => {
    const derived = deriveActions(
      input({
        classes: [mage()],
        spells: [
          spell({
            heal: '2d4 + 4 TEMP',
            scaling: [{ level: 2, damage: [], heal: '2d4 + 9 TEMP', note: null }],
          }),
        ],
      }),
    );

    const cast = actionFor(derived, 'spell:test/spell:test/mage');

    expect(cast.steps[0]).toMatchObject({ kind: 'heal', dice: '2d4 + 4', temporary: true });
    expect(spellCastAt(cast, 2).steps[0]).toMatchObject({ dice: '2d4 + 9', temporary: true });
  });

  it('heals half the damage dealt without a roll of its own', () => {
    const derived = deriveActions(
      input({
        classes: [mage()],
        spells: [spell({ heal: 'HALF', damage: [{ dice: '3d6', type: 'necrotic' }] })],
      }),
    );

    const cast = actionFor(derived, 'spell:test/spell:test/mage');

    expect(cast.healsHalf).toBe(true);
    expect(cast.steps.some((step) => step.kind === 'heal')).toBe(false);
  });

  it('keeps the save of damage dealt on its own, at any slot', () => {
    const derived = deriveActions(
      input({
        classes: [mage()],
        spells: [
          spell({
            damage: [{ dice: '5d6', type: 'cold', separate: true, save: 'CON' }],
            scaling: [
              { level: 2, damage: [{ dice: '6d6', type: 'cold', separate: true }], heal: null, note: null },
            ],
          }),
        ],
      }),
    );

    const cast = actionFor(derived, 'spell:test/spell:test/mage');

    expect(cast.separateDamage?.ability).toBe('CON');
    expect(spellCastAt(cast, 2).separateDamage?.ability).toBe('CON');
  });

  it('logs the save DC a spell produces instead of rolling the character’s save', () => {
    const derived = deriveActions(
      input({
        classes: [mage()],
        spells: [spell({ name: 'Sacred Flame', save: { ability: 'DEX' } })],
      }),
    );

    const cast = actionFor(derived, 'spell:test/spell:test/mage');
    expect(render(cast.steps[0].label)).toContain('DEX save against DC 10');
    expect(cast.costs).toHaveLength(1);
  });

  it('spends a pact slot for the same spell a wizard casts from a slot', () => {
    const derived = deriveActions(
      input({
        classes: [mage({ ref: 'test/warlock', name: 'Warlock', castingProgression: 'pact' })],
        spells: [spell({ classRef: 'test/warlock' })],
      }),
    );

    const pactCost = actionFor(derived, 'spell:test/spell:test/warlock').costs[0];
    expect(pactCost).toMatchObject({ pool: 'pact' });
    expect(render(pactCost.label)).toBe('Pact slot 1');
  });

  it('casts a leveled spell from the chosen slot row and names the level', () => {
    const derived = deriveActions(
      input({
        classes: [mage()],
        spells: [
          spell({
            damage: [{ dice: '1d10', type: 'fire' }],
            scaling: [
              { level: 2, damage: [{ dice: '2d10', type: 'fire' }], heal: null, note: null },
            ],
          }),
        ],
      }),
    );
    const base = actionFor(derived, 'spell:test/spell:test/mage');

    const upcast = spellCastAt(base, 2);

    expect(render(upcast.name)).toBe('Spell (slot level 2)');
    expect(upcast.costs[0]).toMatchObject({ level: 2 });
    expect(render(upcast.costs[0].label)).toBe('Level 2 slot');
    expect(upcast.steps[0].damage).toEqual([{ dice: '2d10', type: 'fire' }]);
  });

  it('falls back to the base effect when the chosen level has no row', () => {
    const derived = deriveActions(
      input({
        classes: [mage()],
        spells: [
          spell({
            damage: [{ dice: '1d10', type: 'fire' }],
            scaling: [
              { level: 3, damage: [{ dice: '3d10', type: 'fire' }], heal: null, note: null },
            ],
          }),
        ],
      }),
    );
    const base = actionFor(derived, 'spell:test/spell:test/mage');

    const cast = spellCastAt(base, 2);

    expect(cast.costs[0]).toMatchObject({ level: 2 });
    expect(cast.steps[0].damage).toEqual([{ dice: '1d10', type: 'fire' }]);
  });

  it('leaves a cantrip without a slot level', () => {
    const derived = deriveActions(
      input({
        classes: [mage()],
        spells: [spell({ level: 0, damage: [{ dice: '1d10', type: 'fire' }] })],
      }),
    );
    const cantrip = actionFor(derived, 'spell:test/spell:test/mage');

    expect(spellCastAt(cantrip, 2)).toBe(cantrip);
  });

  it('spends a slot for any leveled spell, always prepared or not, and none for a cantrip', () => {
    const derived = deriveActions(
      input({
        classes: [mage()],
        spells: [
          spell({ ref: 'test/cantrip', level: 0 }),
          spell({ ref: 'test/ritual', ritual: true }),
          spell({ ref: 'test/granted', granted: true, classRef: null }),
        ],
      }),
    );

    expect(
      derived.filter((entry) => entry.group === 'magic').map((entry) => entry.costs.length),
    ).toEqual([0, 1, 1]);
  });

  it('casts a lineage spell with the ability the player chose for the lineage', () => {
    const owner = character({
      abilities: character().abilities.map((entry) => {
        if (entry.ability === 'WIS') return { ...entry, base: 16 };
        return entry;
      }),
      featureChoices: [
        {
          feature: 'test/elf-elven-lineage',
          choiceKey: 'casting-ability',
          pickNo: 1,
          payload: { ability: 'WIS' },
        },
      ],
    });
    const derived = deriveActions(
      input({
        character: owner,
        spells: [
          spell({
            ref: 'test/faerie-fire',
            granted: true,
            classRef: null,
            save: { ability: 'DEX' },
          }),
        ],
      }),
    );

    const cast = actionFor(derived, 'spell:test/faerie-fire:granted');
    expect(render(cast.steps[0].label)).toContain('DC 13');
  });

  it('casts a spell the character picked for a free-cast feature without a slot', () => {
    const owner = character({
      featureChoices: [
        {
          feature: 'test/spell-mastery',
          choiceKey: 'mastery-1',
          pickNo: 1,
          payload: { spell: 'test/mastered' },
        },
      ],
    });
    const derived = deriveActions(
      input({
        character: owner,
        classes: [mage()],
        spells: [spell({ ref: 'test/mastered', level: 1 })],
        features: [
          {
            ref: 'test/spell-mastery',
            name: 'Spell Mastery',
            description: null,
            ownerKind: 'class',
            owner: 'test/mage',
            ownerName: 'Mage',
            level: 18,
            freeCast: 'at_will',
          },
        ],
      }),
    );

    const cast = actionFor(derived, 'spell:test/mastered:test/mage');
    expect(cast.costs).toEqual([]);
  });

  it('names the Metamagic options the character picked', () => {
    const owner = character({
      featureChoices: [
        {
          feature: 'test/metamagic',
          choiceKey: 'metamagic',
          pickNo: 1,
          payload: { valueText: 'test/quickened' },
        },
      ],
    });
    const derived = deriveActions(
      input({
        character: owner,
        classes: [mage()],
        spells: [spell({ ref: 'test/bolt', level: 1 })],
        features: [
          {
            ref: 'test/metamagic',
            name: 'Metamagic',
            description: null,
            ownerKind: 'class',
            owner: 'test/mage',
            ownerName: 'Mage',
            level: 2,
            metamagic: true,
          },
        ],
        metamagics: [
          {
            ref: 'test/quickened',
            name: 'Quickened Spell',
            description: null,
            cost: 2,
            resource: 'test/sorcery-points',
          },
          {
            ref: 'test/subtle',
            name: 'Subtle Spell',
            description: null,
            cost: 1,
            resource: 'test/sorcery-points',
          },
        ],
      }),
    );

    const cast = actionFor(derived, 'spell:test/bolt:test/mage');
    expect(cast.metamagics).toEqual([
      {
        ref: 'test/quickened',
        name: 'Quickened Spell',
        description: null,
        cost: 2,
        resource: 'test/sorcery-points',
      },
    ]);
  });

  it('casts a fixed free spell without a slot once its feature is owned', () => {
    const derived = deriveActions(
      input({
        classes: [mage()],
        spells: [spell({ ref: 'test/smite', level: 1 })],
        features: [
          {
            ref: 'test/smite-feature',
            name: 'Smite',
            description: null,
            ownerKind: 'class',
            owner: 'test/mage',
            ownerName: 'Mage',
            level: 2,
          },
        ],
        spellFreeCasts: [
          { feature: 'test/smite-feature', spell: 'test/smite', interval: 'long_rest' },
        ],
      }),
    );

    const cast = actionFor(derived, 'spell:test/smite:test/mage');
    expect(cast.costs).toEqual([]);
  });

  it('spends a use from the pool behind a chosen free cast', () => {
    const owner = character({
      featureChoices: [
        {
          feature: 'test/signature',
          choiceKey: 'signature',
          pickNo: 1,
          payload: { spell: 'test/signature-spell' },
        },
      ],
    });
    const derived = deriveActions(
      input({
        character: owner,
        classes: [mage()],
        spells: [spell({ ref: 'test/signature-spell', level: 3 })],
        features: [
          {
            ref: 'test/signature',
            name: 'Signature Spells',
            description: null,
            ownerKind: 'class',
            owner: 'test/mage',
            ownerName: 'Mage',
            level: 20,
            freeCast: 'short_rest',
            freeCastResource: 'test/signature-pool',
          },
        ],
      }),
    );

    const cast = actionFor(derived, 'spell:test/signature-spell:test/mage');
    expect(cast.costs).toEqual([
      expect.objectContaining({
        kind: 'resource',
        resource: 'test/signature-pool',
        amount: 1,
      }),
    ]);
  });

  it('spends a use from the pool behind a fixed free cast', () => {
    const derived = deriveActions(
      input({
        classes: [mage()],
        spells: [spell({ ref: 'test/smite', level: 1 })],
        features: [
          {
            ref: 'test/smite-feature',
            name: 'Smite',
            description: null,
            ownerKind: 'class',
            owner: 'test/mage',
            ownerName: 'Mage',
            level: 2,
          },
        ],
        spellFreeCasts: [
          {
            feature: 'test/smite-feature',
            spell: 'test/smite',
            interval: 'long_rest',
            resource: 'test/smite-pool',
          },
        ],
      }),
    );

    const cast = actionFor(derived, 'spell:test/smite:test/mage');
    expect(cast.costs).toEqual([
      expect.objectContaining({
        kind: 'resource',
        resource: 'test/smite-pool',
        amount: 1,
      }),
    ]);
  });

  it('uses the cantrip scaling at or below the character level', () => {
    const owner = character({
      classes: [{ class: 'test/fighter', level: 5, subclass: null }],
    });
    const derived = deriveActions(
      input({
        character: owner,
        classes: [mage()],
        spells: [
          spell({
            level: 0,
            attack: { ability: null, bonus: 0 },
            damage: [{ dice: '1d10', type: 'fire' }],
            scaling: [
              { level: 5, damage: [{ dice: '2d10', type: 'fire' }], heal: null, note: null },
              { level: 11, damage: [{ dice: '3d10', type: 'fire' }], heal: null, note: null },
            ],
          }),
        ],
      }),
    );

    expect(actionFor(derived, 'spell:test/spell:test/mage').steps[0].damage).toEqual([
      { dice: '2d10', type: 'fire' },
    ]);
  });

  it('keeps a utility spell castable with a note step', () => {
    const derived = deriveActions(
      input({ classes: [mage()], spells: [spell({ name: 'Light', level: 0 })] }),
    );

    const cast = actionFor(derived, 'spell:test/spell:test/mage').steps[0];
    expect(cast.kind).toBe('note');
    expect(render(cast.label)).toBe('Cast Light.');
  });

  const pool = (name: string) => ({ ref: 'test/pool', name, featureRef: 'test/feature' }) as never;
  const owner = (description: string) => ({
    ref: 'test/feature',
    name: 'Feature',
    description,
    ownerKind: 'class' as const,
    owner: 'test/mage',
    ownerName: 'Mage',
    level: 1,
  });
  const spender = (ownedBy: string) =>
    ({
      ref: 'test/act',
      ownerKind: 'feature',
      owner: ownedBy,
      costs: [{ kind: 'resource', resource: 'test/pool' }],
    }) as never;

  it('adds no row for a pool its own feature already has an action for', () => {
    const derived = deriveActions(
      input({ resources: [pool('Surge')], actions: [spender('test/feature')] }),
    );

    expect(derived.map((entry) => entry.ref)).not.toContain('resource:test/pool');
  });

  it('keeps the pool row when another feature spends the pool', () => {
    const derived = deriveActions(
      input({ resources: [pool('Points')], actions: [spender('test/wings')] }),
    );

    expect(derived.map((entry) => entry.ref)).toContain('resource:test/pool');
  });

  it.each([
    ['As a Bonus Action, you flare.', 'bonus_action'],
    ['Como acción adicional, brillas.', 'bonus_action'],
    ['You can take a Reaction to flare.', 'reaction'],
    ['Puedes usar una reacción para brillar.', 'reaction'],
    ['As an action, you flare.', 'action'],
    ['Como acción, brillas.', 'action'],
    ['As a Magic action, pick a spell that needs no Reaction.', 'action'],
    ['Como acción de magia, elige un conjuro que no requiera una reacción.', 'action'],
    ['You flare.', 'manual'],
  ])('reads what a pool costs from "%s"', (description, activation) => {
    const derived = deriveActions(
      input({ resources: [pool('Flare')], features: [owner(description)] }),
    );

    expect(actionFor(derived, 'resource:test/pool').activation).toBe(activation);
  });

  it.each([
    ['Acción', 'action'],
    ['Acción o ritual', 'action'],
    ['Acción adicional', 'bonus_action'],
    ['Reacción, que llevas a cabo al recibir daño', 'reaction'],
    ['10 minutos', 'manual'],
  ])('files a spell with the casting time "%s"', (castingTime, activation) => {
    const derived = deriveActions(input({ classes: [mage()], spells: [spell({ castingTime })] }));

    expect(actionFor(derived, 'spell:test/spell:test/mage').activation).toBe(activation);
  });

  it('notes loading and ammunition from the weapon fields', () => {
    const owner = carrying(character(), 'pack/bow', 'pack/arrow');
    const derived = deriveActions(
      input({
        character: { ...owner, items: [
          { item: 'pack/bow', quantity: 1, equipped: true, attuned: false },
          { item: 'pack/arrow', quantity: 7, equipped: false, attuned: false },
        ] },
        items: [
          item('pack/bow', 'Bow', {
            weapon: weapon({
              category: 'martial_ranged',
              properties: ['heavy', 'loading', 'ammunition'],
              ammunition: 'pack/arrow',
            }),
          }),
          item('pack/arrow', 'Arrow'),
        ],
      }),
    );

    const note = actionFor(derived, 'weapon:pack/bow').note;
    const rendered = note === null ? '' : render(note);
    expect(rendered).toContain('Loading');
    expect(rendered).toContain('Ammunition: 7 left');
    expect(actionFor(derived, 'weapon:pack/bow').ammunition).toBe('pack/arrow');
  });
});

describe('which actions get a row', () => {
  const note: ActionStep = {
    kind: 'note',
    label: text('Gain extra movement equal to your Speed.'),
    ability: null,
    proficiency: 'none',
    bonus: 0,
    damageBonus: 0,
    dc: null,
    damage: [],
    dice: null,
    note: null,
    duration: null,
    condition: null,
    effect: null,
    concentration: false,
    resource: null,
    amount: null,
  };

  const action = (overrides: Partial<ActionDetail> = {}): ActionDetail => ({
    ref: 'core/dash',
    key: 'dash',
    name: text('Dash'),
    source: 'core',
    group: 'standard',
    activation: 'action',
    note: null,
    ownerKind: 'character',
    owner: 'core',
    costs: [],
    steps: [note],
    ...overrides,
  });

  it('leaves a log-only standard action as a mention', () => {
    expect(actionProducesRoll(action())).toBe(false);
    expect(actionNeedsRow(action())).toBe(false);
  });

  it('gives an attack its own row', () => {
    const attack = action({ steps: [{ ...note, kind: 'attack' }] });

    expect(actionProducesRoll(attack)).toBe(true);
    expect(actionNeedsRow(attack)).toBe(true);
  });

  it('keeps a note-only action that spends a resource', () => {
    const secondWind = action({
      costs: [
        { kind: 'resource', label: text('Second Wind'), resource: 'pack/second-wind', level: null, amount: 1, pool: null },
      ],
    });

    expect(actionNeedsRow(secondWind)).toBe(true);
  });

  it('keeps an action whose step spends a resource', () => {
    const spend = action({ steps: [{ ...note, kind: 'spend' }] });

    expect(actionProducesRoll(spend)).toBe(false);
    expect(actionNeedsRow(spend)).toBe(true);
  });

  it('keeps a reaction that only mitigates or rerolls', () => {
    const dodge = action({
      activation: 'reaction',
      steps: [],
      mitigation: {
        trigger: 'hit',
        operation: 'half',
        dice: null,
        ability: null,
        classRef: null,
        multiplier: 1,
      },
    });
    const indomitable = action({
      activation: 'reaction',
      steps: [],
      reroll: {
        trigger: 'save_failed',
        bonusKind: 'class_level',
        amount: null,
        ability: null,
        classRef: 'test/fighter',
      },
    });

    expect(actionProducesRoll(dodge)).toBe(false);
    expect(actionNeedsRow(dodge)).toBe(true);
    expect(actionNeedsRow(indomitable)).toBe(true);
  });

  it('reads a reaction’s flat value from its ability and class level', () => {
    const context = {
      classLevel: (ref: string): number => {
        if (ref === 'test/monk') return 6;
        if (ref === 'test/fighter') return 5;
        return 0;
      },
      characterLevel: 9,
      abilityModifier: (ability: AbilityCode): number => {
        if (ability === 'DEX') return 3;
        if (ability === 'WIS') return 2;
        return 0;
      },
      proficiencyBonus: 4,
    };

    expect(
      mitigationFlat(
        {
          trigger: 'hit',
          operation: 'reduce',
          dice: '1d10',
          ability: 'DEX',
          classRef: 'test/monk',
          multiplier: 1,
        },
        context,
      ),
    ).toBe(9);
    expect(
      mitigationFlat(
        {
          trigger: 'fall',
          operation: 'reduce',
          dice: null,
          ability: null,
          classRef: 'test/monk',
          multiplier: 5,
        },
        context,
      ),
    ).toBe(30);
  });

  it('reads a reroll bonus from its kind and references', () => {
    const context = {
      classLevel: (ref: string): number => (ref === 'test/fighter' ? 5 : 0),
      characterLevel: 9,
      abilityModifier: (ability: AbilityCode): number => (ability === 'WIS' ? 2 : 0),
      proficiencyBonus: 4,
    };

    expect(
      rerollBonus(
        {
          trigger: 'save_failed',
          bonusKind: 'class_level',
          amount: null,
          ability: null,
          classRef: 'test/fighter',
        },
        context,
      ),
    ).toBe(5);
    expect(
      rerollBonus(
        {
          trigger: 'save_failed',
          bonusKind: 'ability_modifier',
          amount: null,
          ability: 'WIS',
          classRef: null,
        },
        context,
      ),
    ).toBe(2);
    expect(
      rerollBonus(
        {
          trigger: 'save_failed',
          bonusKind: 'proficiency_bonus',
          amount: null,
          ability: null,
          classRef: null,
        },
        context,
      ),
    ).toBe(4);
  });
});
