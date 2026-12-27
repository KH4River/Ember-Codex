import type { ContentEntries, ContentKind } from '../models/Authoring';
import type {
  PackAbilityDamage,
  PackArmour,
  PackBackground,
  PackFeat,
  PackInvocation,
  PackItem,
  PackMetamagic,
  PackMetamagicEffect,
  PackSpecies,
  PackSpeciesVariant,
  PackSpell,
  PackSpellScaling,
  PackWeapon,
  PackWeaponRange,
} from '../models/ContentPack';
import {
  ARMOUR_TYPES,
  FEAT_CATEGORIES,
  FREE_CASTS,
  SIZES,
  SPELL_SCHOOLS,
  VARIANT_KINDS,
} from '../models/CustomItem';
import { newKey } from '../packs/copyEntry';
import { actionList, damageList } from './actionForm';
import { classBody, subclassBody } from './classForm';
import type { FormContext, FormLabel } from './context';
import { damageModifierList, effectList } from './effectForm';
import { equipmentList, newPool, poolBody } from './equipmentForm';
import {
  choiceList,
  featureList,
  freeSpellList,
  resourceList,
  spellLevelField,
} from './featureForm';
import {
  choiceField,
  formBody,
  manyField,
  manyObjects,
  numberField,
  partOf,
  optionalChoice,
  optionalNumber,
  optionalText,
  optionalToggle,
  setKey,
  textField,
  toggleField,
  type FormBody,
  type FormField,
  type KeysTo,
  type ListSpec,
  type PartSpec,
  type Place,
} from './form';

type EntryBodies = {
  [K in ContentKind]: (place: Place<ContentEntries[K]>, context: FormContext) => FormBody;
};

/** The form of each kind of entry. */
export const ENTRY_BODIES: EntryBodies = {
  item: itemBody,
  spell: spellBody,
  feat: featBody,
  background: backgroundBody,
  species: speciesBody,
  subclass: subclassBody,
  class: classBody,
  invocation: invocationBody,
  metamagic: metamagicBody,
};

function nameField<T extends { name: string }>(place: Place<T>, { label }: FormContext): FormField {
  const at = place as unknown as Place<{ name: string }>;
  return textField(at, 'name', label('name'), { required: true, wide: true });
}

const LONG_TEXT = { wide: true, multiline: true };

// ---- Items ----

function itemBody(place: Place<PackItem>, context: FormContext): FormBody {
  const { label } = context;
  return formBody(
    [
      nameField(place, context),
      optionalText(place, 'description', label('description'), LONG_TEXT),
      numberField(place, 'weight', label('weight'), { min: 0, step: 0.5 }),
      numberField(place, 'costCp', label('cost'), { min: 0 }),
      toggleField(place, 'requiresAttunement', label('attunement')),
      optionalToggle(place, 'isMagicalItem', label('magical')),
      optionalToggle(place, 'ammunition', label('isAmmunition')),
    ],
    [
      partOf(place, 'weapon').group(
        { title: label('weapon') },
        () => ({ category: 'simple_melee', damageDice: '', damageType: '', properties: [] }),
        (group) => weaponBody(group, context),
      ),
      partOf(place, 'armour').group(
        { title: label('armour') },
        () => ({ armourType: 'light', baseAc: 10, stealthDisadvantage: false }),
        (group) => armourBody(group, context),
      ),
      ...usePartsOf(place, context),
    ],
  );
}

/** The parts items and spells share. */
function usePartsOf(place: Place<PackItem>, context: FormContext): PartSpec[] {
  return [
    partOf(place, 'effects').list(effectList(context)),
    partOf(place, 'actions').list(actionList(context)),
    partOf(place, 'damageModifiers').list(damageModifierList(context)),
  ];
}

function weaponBody(place: Place<PackWeapon>, context: FormContext): FormBody {
  const { label, codes, vocabulary } = context;
  return {
    ...formBody(
      [
        choiceField(place, 'category', label('category'), codes(vocabulary.categories)),
        textField(place, 'damageDice', label('dice'), {
          placeholder: '1d8',
          dice: true,
          required: true,
        }),
        choiceField(place, 'damageType', label('damageType'), context.damageTypes),
        manyField(place, 'properties', label('properties'), codes(vocabulary.properties)),
      ],
      [
        partOf(place, 'versatileDice').field(
          () => '',
          (at) =>
            textField(at, 'versatileDice', label('versatileDice'), {
              placeholder: '1d10',
              dice: true,
              required: true,
            }),
        ),
        partOf(place, 'masteryProperty').field(
          () => 'cleave',
          (at) => choiceField(at, 'masteryProperty', label('mastery'), codes(vocabulary.masteries)),
        ),
        partOf(place, 'attackBonus').field(
          () => 1,
          (at) => numberField(at, 'attackBonus', label('attackBonus')),
        ),
        partOf(place, 'damageBonus').field(
          () => 1,
          (at) => numberField(at, 'damageBonus', label('damageBonus')),
        ),
        partOf(place, 'range').group(
          { title: label('range') },
          () => ({ normal: 5 }),
          (group) => rangeBody(group, context),
        ),
        partOf(withThrownPair(place), 'thrownRange').group(
          { title: label('thrownRange') },
          () => ({ normal: 20, long: 60 }),
          (group) => rangeBody(group, context),
        ),
        partOf(place, 'ammunition').field(
          () => '',
          (at) => choiceField(at, 'ammunition', label('ammunitionRef'), context.ammunition),
        ),
      ],
    ),
    menu: label('moreAboutIt'),
  };
}

type PairedWeapon = Omit<PackWeapon, 'thrownRange'> & { thrownRange?: PackWeaponRange };

/** An older pack writes a thrown range as its normal distance alone. */
function withThrownPair(place: Place<PackWeapon>): Place<PairedWeapon> {
  return {
    value: pairedWeapon(place.value),
    change: (update) => place.change((weapon) => update(pairedWeapon(weapon))),
  };
}

function pairedWeapon({ thrownRange, ...weapon }: PackWeapon): PairedWeapon {
  if (thrownRange === undefined) return weapon;
  if (typeof thrownRange === 'number') return { ...weapon, thrownRange: { normal: thrownRange } };
  return { ...weapon, thrownRange };
}

function rangeBody(place: Place<PackWeaponRange>, { label }: FormContext): FormBody {
  return formBody([
    numberField(place, 'normal', label('rangeNormal'), { min: 1, fallback: 5 }),
    optionalNumber(place, 'long', label('rangeLong'), { min: 1 }),
  ]);
}

function armourBody(place: Place<PackArmour>, { label, codes }: FormContext): FormBody {
  return formBody([
    choiceField(place, 'armourType', label('armourType'), codes(ARMOUR_TYPES)),
    numberField(place, 'baseAc', label('baseAc'), { min: 0 }),
    optionalNumber(place, 'maxDexBonus', label('maxDex'), { min: 0 }),
    optionalNumber(place, 'strength', label('strength'), { min: 1 }),
    toggleField(place, 'stealthDisadvantage', label('stealth')),
  ]);
}

// ---- Spells ----

function spellBody(place: Place<PackSpell>, context: FormContext): FormBody {
  const { label } = context;
  const heading = label('headingRolls');
  const uses = label('headingUses');
  return formBody(spellFields(place, context), [
    partOf(place, 'attack').group(
      { title: label('spellAttack'), heading },
      () => ({}),
      (group) =>
        formBody([
          optionalChoice(
            group,
            'ability',
            label('ability'),
            context.abilities,
            label('castingAbility'),
          ),
          optionalNumber(group, 'bonus', label('attackBonus')),
        ]),
    ),
    partOf(place, 'save').group(
      { title: label('savingThrow'), heading },
      () => ({ ability: 'DEX' }),
      (group) => formBody([choiceField(group, 'ability', label('ability'), context.abilities)]),
    ),
    partOf(place, 'damage').list(spellDamageList(context, heading)),
    healPart(place, context, heading),
    partOf(place, 'scaling').list(scalingList(place, context, heading)),
    partOf(place, 'effects').list(effectList(context, uses)),
    partOf(place, 'actions').list(actionList(context, uses)),
    partOf(place, 'damageModifiers').list(damageModifierList(context, uses)),
  ]);
}

function spellFields(place: Place<PackSpell>, context: FormContext): FormField[] {
  const { label, codes } = context;
  return [
    nameField(place, context),
    spellLevelField(place, 'spellLevel', label('level'), context),
    choiceField(place, 'school', label('school'), codes(SPELL_SCHOOLS)),
    textField(place, 'castingTime', label('castingTime'), { required: true }),
    textField(place, 'spellRange', label('spellRange'), { required: true }),
    textField(place, 'duration', label('duration'), { required: true }),
    numberField(place, 'materialCostCp', label('materialCost'), { min: 0 }),
    manyField(place, 'classes', label('classes'), context.rows('class')),
    ...(['concentration', 'ritual', 'verbal', 'somatic', 'material'] as const).map((key) =>
      toggleField(place, key, label(key)),
    ),
    optionalText(place, 'description', label('description'), LONG_TEXT),
  ];
}

/** Words the dice of a spell may end in, in the order they are written. */
const DICE_ENDINGS = { castingModifier: ' + MOD', temporary: ' TEMP' } as const;

type DiceEnding = keyof typeof DICE_ENDINGS;

/** Spell dice as a box for the dice and a switch for each ending. */
function spellDiceFields<T>(
  place: Place<T>,
  key: KeysTo<T, string>,
  endings: DiceEnding[],
  { label }: FormContext,
): FormField[] {
  const text = place.value[key] as string;
  const on = endings.filter((ending) => text.includes(DICE_ENDINGS[ending]));
  const dice = on.reduce((left, ending) => left.replace(DICE_ENDINGS[ending], ''), text);
  const write = (typed: string, kept: DiceEnding[]) =>
    setKey(
      place,
      key,
      (typed + kept.map((ending) => DICE_ENDINGS[ending]).join('')) as T[typeof key],
    );
  return [
    {
      kind: 'text',
      key,
      label: label('dice'),
      value: dice,
      placeholder: '2d8',
      required: true,
      dice: true,
      change: (raw) => write(raw, on),
    },
    ...endings.map((ending): FormField => ({
      kind: 'toggle',
      key: ending,
      label: label(ending),
      value: on.includes(ending),
      change: (added) =>
        write(
          dice,
          endings.filter(
            (each) => (each === ending && added) || (each !== ending && on.includes(each)),
          ),
        ),
    })),
  ];
}

function spellDamageList(context: FormContext, heading?: string): ListSpec<PackAbilityDamage> {
  const { label } = context;
  return {
    ...damageList(context, heading),
    body: (row) =>
      formBody([
        ...spellDiceFields(row, 'dice', ['castingModifier'], context),
        choiceField(row, 'type', label('damageType'), context.damageTypes),
        optionalChoice(row, 'save', label('ownSaveOf'), context.abilities, label('none')),
        optionalToggle(row, 'separate', label('separate')),
      ]),
  };
}

function healPart<T extends { heal?: string }>(
  place: Place<T>,
  context: FormContext,
  heading: string | null = null,
): PartSpec {
  const at = place as unknown as Place<{ heal: string }>;
  const title = context.label('heal');
  if (place.value.heal === undefined) {
    const edit = setKey(at, 'heal', '');
    return { offered: { key: 'heal', label: title, heading, edit, opens: null } };
  }
  return {
    shown: {
      kind: 'group',
      key: 'heal',
      title,
      body: () => formBody(spellDiceFields(at, 'heal', ['castingModifier', 'temporary'], context)),
      remove: setKey(at, 'heal', undefined),
    },
  };
}

/** A cantrip grows with the character, a spell with its slot. */
function scalingList(
  { value: { spellLevel } }: Place<PackSpell>,
  context: FormContext,
  heading: string,
): ListSpec<PackSpellScaling> {
  const { label } = context;
  let level = label('slotLevel');
  if (spellLevel === 0) level = label('characterLevel');
  return {
    title: label('scaling'),
    heading,
    starts: [
      {
        label: label('addLevelRow'),
        start: () => ({ level: spellLevel + 1, damage: [{ dice: '', type: '' }] }),
      },
    ],
    card: (row) => ({
      title: `${level} ${row.level}`,
      summary: (row.damage ?? []).map(({ dice }) => dice).join(' + '),
    }),
    body: (row) =>
      formBody(
        [numberField(row, 'level', level, { min: 1, max: 20, fallback: 1 })],
        [
          partOf(row, 'damage').list(spellDamageList(context)),
          healPart(row, context),
          partOf(row, 'note').field(
            () => '',
            (at) => textField(at, 'note', label('note'), { wide: true }),
          ),
        ],
      ),
  };
}

// ---- Feats, invocations, metamagic ----

function featBody(place: Place<PackFeat>, context: FormContext): FormBody {
  const { label, codes } = context;
  return formBody(
    [
      nameField(place, context),
      choiceField(place, 'category', label('category'), codes(FEAT_CATEGORIES)),
      optionalToggle(place, 'repeatable', label('repeatable')),
      textField(place, 'description', label('description'), LONG_TEXT),
    ],
    [...featNeeds(place, context), ...featGrants(place, context)],
  );
}

function featNeeds(place: Place<PackFeat>, context: FormContext): PartSpec[] {
  const { label, codes } = context;
  const heading = label('headingNeeds');
  return [
    partOf(place, 'minLevel').field(
      () => 4,
      (at) => minLevelField(at, context),
      heading,
    ),
    partOf(place, 'abilityPrereqs').list({
      title: label('abilityPrereqs'),
      heading,
      starts: [{ label: label('addAbility'), start: () => ({ ability: 'STR', minScore: 13 }) }],
      body: (row) =>
        formBody([
          choiceField(row, 'ability', label('ability'), context.abilities),
          numberField(row, 'minScore', label('minScore'), { min: 1, max: 30, fallback: 13 }),
        ]),
    }),
    partOf(place, 'abilityPrereqMode').field(
      () => 'any',
      (at) =>
        choiceField(at, 'abilityPrereqMode', label('abilityPrereqMode'), codes(['all', 'any'])),
      heading,
    ),
    partOf(place, 'featurePrereqs').list({
      title: label('featurePrereqs'),
      heading,
      starts: [{ label: label('addRequirement'), start: () => ({ choose: 1, from: [] }) }],
      body: (row) =>
        formBody([
          numberField(row, 'choose', label('needed'), { min: 1, fallback: 1 }),
          manyField(row, 'from', label('fromThese'), context.rows('feature')),
        ]),
    }),
    partOf(place, 'prereqText').field(
      () => '',
      (at) => textField(at, 'prereqText', label('prereqText'), { wide: true }),
      heading,
    ),
  ];
}

function minLevelField<T extends { minLevel?: number }>(
  place: Place<T>,
  { label }: FormContext,
): FormField {
  const at = place as unknown as Place<{ minLevel?: number }>;
  return numberField(at, 'minLevel', label('fromLevel'), { min: 1, max: 20, fallback: 1 });
}

function featGrants(place: Place<PackFeat>, context: FormContext): PartSpec[] {
  const { label, codes } = context;
  const changes = label('headingChanges');
  const heading = label('headingSpells');
  return [
    partOf(place, 'effects').list(effectList(context, changes)),
    partOf(place, 'resources').list(resourceList(context, changes)),
    partOf(place, 'choices').list(choiceList(context, changes)),
    partOf(place, 'grantedSpells').field(
      () => [],
      (at) => manyField(at, 'grantedSpells', label('grantedSpells'), context.rows('spell')),
      heading,
    ),
    partOf(place, 'freeSpells').list(freeSpellList(context, heading)),
    partOf(place, 'freeCast').field(
      () => 'long_rest',
      (at) => choiceField(at, 'freeCast', label('freeCast'), codes(FREE_CASTS)),
      heading,
    ),
    partOf(place, 'freeCastResource').field(
      () => '',
      (at) =>
        choiceField(at, 'freeCastResource', label('freeCastResource'), context.rows('resource')),
      heading,
    ),
  ];
}

function invocationBody(place: Place<PackInvocation>, context: FormContext): FormBody {
  const { label } = context;
  const changes = label('headingChanges');
  return formBody(
    [
      nameField(place, context),
      optionalToggle(place, 'repeatable', label('repeatable')),
      textField(place, 'description', label('description'), LONG_TEXT),
    ],
    [
      ...invocationNeeds(place, context),
      partOf(place, 'effects').list(effectList(context, changes)),
      partOf(place, 'resources').list(resourceList(context, changes)),
      partOf(place, 'freeSpells').list({
        title: label('freeSpells'),
        heading: changes,
        starts: [{ label: label('addSpell'), start: () => ({ spell: '', interval: 'at_will' }) }],
        body: (row) =>
          formBody([
            choiceField(row, 'spell', label('spell'), context.rows('spell')),
            choiceField(
              row,
              'interval',
              label('interval'),
              context.codes(['at_will', 'long_rest']),
            ),
            ...onePoolField(row, context),
            optionalToggle(row, 'maximumDice', label('maximumDice')),
          ]),
      }),
    ],
  );
}

type InvocationSpell = NonNullable<PackInvocation['freeSpells']>[number];

/** Only a cast that comes back on a rest is counted. */
function onePoolField(place: Place<InvocationSpell>, context: FormContext): FormField[] {
  if (place.value.interval !== 'long_rest') return [];
  return [choiceField(place, 'resource', context.label('resource'), context.rows('resource'))];
}

function invocationNeeds(place: Place<PackInvocation>, context: FormContext): PartSpec[] {
  const { label } = context;
  const heading = label('headingNeeds');
  const needs = [
    { key: 'featurePrereqs', table: 'feature' },
    { key: 'invocationPrereqs', table: 'invocation' },
    { key: 'subclassPrereqs', table: 'subclass' },
  ] as const;
  return [
    partOf(place, 'minLevel').field(
      () => 2,
      (at) => minLevelField(at, context),
      heading,
    ),
    ...needs.map(({ key, table }) =>
      partOf(place, key).field(
        () => [],
        (at) => manyField(at, key, label(key), context.rows(table)),
        heading,
      ),
    ),
  ];
}

function metamagicBody(place: Place<PackMetamagic>, context: FormContext): FormBody {
  const { label } = context;
  return formBody(
    [
      nameField(place, context),
      numberField(place, 'cost', label('pointCost'), { min: 0 }),
      optionalText(place, 'description', label('description'), LONG_TEXT),
    ],
    [
      partOf(place, 'resource').field(
        () => '',
        (at) => choiceField(at, 'resource', label('spends'), context.rows('resource')),
      ),
      partOf(place, 'effect').group(
        { title: label('changesCast') },
        () => ({}),
        (group) => metamagicEffectBody(group, context),
      ),
    ],
  );
}

function metamagicEffectBody(place: Place<PackMetamagicEffect>, context: FormContext): FormBody {
  const { label } = context;
  const fixed = [
    { key: 'activation', value: 'bonus_action' },
    { key: 'attackMode', value: 'advantage' },
    { key: 'saveMode', value: 'disadvantage' },
    { key: 'components', value: 'none' },
  ] as const;
  const labels: Record<(typeof fixed)[number]['key'], FormLabel> = {
    activation: 'castAsBonus',
    attackMode: 'attackAdvantage',
    saveMode: 'saveDisadvantage',
    components: 'noComponents',
  };
  return formBody([
    ...fixed.map(({ key, value }) => switchField(place, key, value, label(labels[key]))),
    manyField(place, 'damageTypes', label('damageTypes'), context.damageTypes),
    optionalNumber(place, 'rangeMultiplier', label('rangeMultiplier'), { min: 1 }),
    optionalNumber(place, 'durationMultiplier', label('durationMultiplier'), { min: 1 }),
    optionalNumber(place, 'targets', label('targets'), { min: 1 }),
    optionalText(place, 'note', label('note'), { wide: true }),
  ]);
}

/** A key with one possible value is a switch. */
function switchField<K extends keyof PackMetamagicEffect & string>(
  place: Place<PackMetamagicEffect>,
  key: K,
  value: NonNullable<PackMetamagicEffect[K]>,
  label: string,
): FormField {
  return {
    kind: 'toggle',
    key,
    label,
    value: place.value[key] === value,
    change: (on) =>
      place.change((effect) => {
        const next = { ...effect };
        delete next[key];
        if (on) next[key] = value;
        return next;
      }),
  };
}

// ---- Origins ----

function backgroundBody(place: Place<PackBackground>, context: FormContext): FormBody {
  const { label } = context;
  return formBody(
    [
      nameField(place, context),
      optionalText(place, 'description', label('description'), LONG_TEXT),
      manyField(place, 'abilities', label('threeAbilities'), context.abilities),
      manyField(place, 'originFeats', label('originFeats'), context.rows('feat')),
      manyObjects(place, 'skills', 'skill', label('skills'), context.rows('skill')),
      manyObjects(place, 'tools', 'tool', label('tools'), context.rows('tool')),
    ],
    [
      partOf(place, 'toolChoice').group({ title: label('toolChoice') }, newPool, (group) =>
        poolBody(group, 'tool', context),
      ),
      partOf(place, 'startingEquipment').list(equipmentList(context)),
      partOf(place, 'features').list(featureList(context, { levels: false })),
    ],
  );
}

function speciesBody(place: Place<PackSpecies>, context: FormContext): FormBody {
  const { label, codes } = context;
  return formBody(
    [
      nameField(place, context),
      choiceField(place, 'size', label('size'), codes(SIZES)),
      numberField(place, 'speed', label('speed'), { min: 0, step: 5, fallback: 30 }),
    ],
    [
      partOf(place, 'features').list({
        ...featureList(context, { levels: false }),
        title: label('traitsOf'),
      }),
      partOf(place, 'variants').list({
        title: label('variants'),
        starts: [
          {
            label: label('addVariant'),
            start: () => ({ key: newKey(), name: '', variantKind: 'lineage' }),
          },
        ],
        card: ({ name, features = [] }) => ({
          title: name || label('unnamed'),
          summary: features.map((feature) => feature.name).join(' · '),
        }),
        body: (row) => variantBody(row, context),
      }),
    ],
  );
}

function variantBody(place: Place<PackSpeciesVariant>, context: FormContext): FormBody {
  const { label, codes } = context;
  return formBody(
    [
      nameField(place, context),
      choiceField(place, 'variantKind', label('variantKind'), codes(VARIANT_KINDS)),
    ],
    [
      partOf(place, 'features').list({
        ...featureList(context, { levels: false }),
        title: label('traitsOf'),
      }),
    ],
  );
}
