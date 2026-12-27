import { TRAIT_LABELS } from '../characters/sheetText';
import type {
  EffectTraitKind,
  PackDamageModifierRef,
  PackEffect,
  PackEffectArmourClass,
  PackEffectSpeed,
  PackEffectTrait,
  PackRecharge,
  PackRollModifier,
  PackSpellFilter,
} from '../models/ContentPack';
import {
  ARMOUR_CLASS_KINDS,
  DAMAGE_RELATIONS,
  OVERRIDE_ACTIONS,
  OVERRIDE_ACTIVATIONS,
  RECHARGE_INTERVALS,
  ROLL_CONSTRAINTS,
  ROLL_KINDS,
  SENSE_KINDS,
  SIZES,
  SPEED_KINDS,
  SPELL_SCHOOLS,
} from '../models/CustomItem';
import { newKey } from '../packs/copyEntry';
import type { FormContext } from './context';
import {
  choiceField,
  kindField,
  formBody,
  manyField,
  numberField,
  partOf,
  optionalChoice,
  optionalNumber,
  optionalText,
  optionalToggle,
  readOnlyPlace,
  setKey,
  shownTitles,
  textField,
  withKey,
  type FormBody,
  type FormField,
  type ListSpec,
  type PartSpec,
  type Place,
  type ToggleField,
} from './form';

/** The list of effects, on every record that carries them. */
export function effectList(context: FormContext, heading?: string): ListSpec<PackEffect> {
  const { label } = context;
  return {
    title: label('effects'),
    heading,
    starts: [
      { label: label('addEffect'), start: () => ({ key: newKey(), name: '', baseValue: 0 }) },
    ],
    card: (effect) => ({
      title: effect.name || label('unnamed'),
      summary: shownTitles(effectParts(readOnlyPlace(effect), context)),
    }),
    body: (place) => effectBody(place, context),
  };
}

function effectBody(place: Place<PackEffect>, context: FormContext): FormBody {
  const { label } = context;
  return formBody(
    [
      textField(place, 'name', label('name'), { required: true, wide: true }),
      optionalText(place, 'description', label('description'), { wide: true, multiline: true }),
    ],
    effectParts(place, context),
  );
}

function effectParts(place: Place<PackEffect>, context: FormContext): PartSpec[] {
  return [
    ...numberParts(place, context),
    ...protectionParts(place, context),
    ...grantParts(place, context),
    ...limitParts(place, context),
    ...olderParts(place, context),
  ];
}

function numberParts(place: Place<PackEffect>, context: FormContext): PartSpec[] {
  const { label, codes } = context;
  const heading = label('headingRolls');
  return [
    partOf(place, 'rollModifiers').list(rollList(context, heading)),
    partOf(place, 'modifiers').list({
      title: label('abilityModifiers'),
      heading,
      starts: [
        { label: label('addAbilityModifier'), start: () => ({ ability: 'STR', amount: 1 }) },
      ],
      body: (row) =>
        formBody([
          choiceField(row, 'ability', label('ability'), context.abilities),
          numberField(row, 'amount', label('amount')),
          optionalNumber(row, 'maxScore', label('maxScore'), { min: 1, max: 30 }),
          optionalNumber(row, 'maxDelta', label('maxDelta'), { min: 1 }),
          optionalToggle(row, 'setsToPersonalMax', label('setsToPersonalMax')),
        ]),
    }),
    partOf(place, 'armourClass').group(
      { title: label('armourClass'), heading },
      () => ({ kind: 'bonus', base: 1 }),
      (group) => armourClassBody(group, context),
    ),
    partOf(place, 'speeds').list({
      title: label('speeds'),
      heading,
      starts: [{ label: label('addSpeed'), start: () => ({ kind: 'walk', speedDelta: 10 }) }],
      body: (row) => speedBody(row, context),
    }),
    partOf(place, 'senses').list({
      title: label('senses'),
      heading,
      starts: [{ label: label('addSense'), start: () => ({ kind: 'darkvision', rangeFeet: 60 }) }],
      body: (row) =>
        formBody([
          choiceField(row, 'kind', label('senseKind'), codes(SENSE_KINDS)),
          numberField(row, 'rangeFeet', label('rangeFeet'), { min: 5, step: 5 }),
        ]),
    }),
    partOf(place, 'hpMaxPerLevel').field(
      () => 1,
      (at) => numberField(at, 'hpMaxPerLevel', label('hpMaxPerLevel'), { min: 1 }),
      heading,
    ),
    partOf(place, 'size').field(
      () => 'large',
      (at) => choiceField(at, 'size', label('size'), codes(SIZES)),
      heading,
    ),
    partOf(place, 'crit').group(
      { title: label('critRange'), heading },
      () => ({ threshold: 19 }),
      (group) =>
        formBody([
          numberField(group, 'threshold', label('critFrom'), { min: 2, max: 20, fallback: 20 }),
        ]),
    ),
  ];
}

function protectionParts(place: Place<PackEffect>, context: FormContext): PartSpec[] {
  const { label, codes } = context;
  const heading = label('headingProtection');
  return [
    partOf(place, 'damageModifiers').list(damageModifierList(context, heading)),
    partOf(place, 'conditionModifiers').list({
      title: label('conditionModifiers'),
      heading,
      starts: [
        {
          label: label('addConditionModifier'),
          start: () => ({ condition: '', relation: 'immune' }),
        },
      ],
      body: (row) =>
        formBody([
          choiceField(row, 'condition', label('condition'), context.rows('condition')),
          choiceField(row, 'relation', label('relation'), codes(DAMAGE_RELATIONS)),
        ]),
    }),
    partOf(place, 'saveProficiencies').field(
      () => [],
      (at) => manyField(at, 'saveProficiencies', label('saveProficiencies'), context.abilities),
      heading,
    ),
  ];
}

function grantParts(place: Place<PackEffect>, context: FormContext): PartSpec[] {
  const { label, codes, vocabulary } = context;
  const heading = label('headingGrants');
  return [
    partOf(place, 'languages').field(
      () => [],
      (at) => manyField(at, 'languages', label('languages'), context.rows('language')),
      heading,
    ),
    partOf(place, 'weaponProperties').field(
      () => [],
      (at) =>
        manyField(at, 'weaponProperties', label('weaponProperties'), codes(vocabulary.properties)),
      heading,
    ),
    partOf(place, 'weaponStyle').group(
      { title: label('weaponStyle'), heading },
      () => ({}),
      (group) =>
        formBody([
          optionalToggle(group, 'offHandModifier', label('offHandModifier')),
          optionalNumber(group, 'twoHandedMinimum', label('twoHandedMinimum'), { min: 1 }),
        ]),
    ),
    partOf(place, 'cantripRange').group(
      { title: label('cantripRange'), heading },
      () => ({ class: '', minRange: 10, bonusRange: 30 }),
      (group) =>
        formBody([
          choiceField(group, 'class', label('class'), context.rows('class')),
          numberField(group, 'minRange', label('minRange'), { min: 0 }),
          numberField(group, 'bonusRange', label('bonusRange'), { min: 1 }),
          optionalNumber(group, 'ownerLevel', label('fromLevel'), { min: 1, max: 20 }),
          optionalToggle(group, 'perLevel', label('perLevel')),
          optionalToggle(group, 'picked', label('pickedCantrips')),
        ]),
    ),
    partOf(place, 'extraActions').field(
      () => 1,
      (at) => numberField(at, 'extraActions', label('extraActions'), { min: 1 }),
      heading,
    ),
    partOf(place, 'actionOverrides').list({
      title: label('actionOverrides'),
      heading,
      starts: [
        {
          label: label('addActionOverride'),
          start: () => ({ action: 'dash', activation: 'bonus_action' }),
        },
      ],
      body: (row) =>
        formBody([
          choiceField(row, 'action', label('action'), codes(OVERRIDE_ACTIONS)),
          choiceField(row, 'activation', label('activation'), codes(OVERRIDE_ACTIVATIONS)),
        ]),
    }),
    partOf(place, 'attunementMax').field(
      () => 4,
      (at) => numberField(at, 'attunementMax', label('attunementMax'), { min: 4 }),
      heading,
    ),
  ];
}

function limitParts(place: Place<PackEffect>, context: FormContext): PartSpec[] {
  const { label } = context;
  return [
    partOf(place, 'recharge').group(
      { title: label('recharge'), heading: label('headingLimits') },
      () => ({ interval: 'long_rest', usesMax: 1 }),
      (group) => rechargeBody(group, context),
    ),
    partOf(place, 'whileActive').field(
      () => '',
      (at) => choiceField(at, 'whileActive', label('whileActive'), context.rows('effect')),
      label('headingLimits'),
    ),
    partOf(place, 'traits').list({
      title: label('traits'),
      heading: label('headingSpecial'),
      starts: [{ label: label('addTrait'), start: () => ({ kind: 'reroll_ones' }) }],
      body: (row) => traitBody(row, context),
    }),
  ];
}

/** What older packs wrote: shown so it can be read and removed, never offered. */
function olderParts(place: Place<PackEffect>, context: FormContext): PartSpec[] {
  const { label } = context;
  const parts = [
    partOf(place, 'speed').group(
      { title: label('speeds') },
      () => ({ speedDelta: 10 }),
      (group) => speedBody(group, context),
    ),
    partOf(place, 'darkvision').group(
      { title: context.code('darkvision') },
      () => ({ rangeFeet: 60 }),
      (group) => formBody([numberField(group, 'rangeFeet', label('rangeFeet'), { min: 5 })]),
    ),
  ];
  return parts.filter((part) => 'shown' in part);
}

// ---- Rolls ----

function rollList(context: FormContext, heading: string): ListSpec<PackRollModifier> {
  const { label } = context;
  return {
    title: label('rollModifiers'),
    heading,
    starts: [
      {
        label: label('addRollModifier'),
        start: () => ({ scope: 'ability_check', kind: 'advantage' }),
      },
    ],
    body: (place) => rollBody(place, context),
  };
}

function rollBody(place: Place<PackRollModifier>, context: FormContext): FormBody {
  const { label, codes, vocabulary } = context;
  const kind = kindField(place, 'kind', label('kind'), codes(ROLL_KINDS), (picked, row) =>
    ofKind(row, picked),
  );
  return {
    ...formBody(
      [
        choiceField(place, 'scope', label('scope'), codes(vocabulary.rollScopes)),
        kind,
        ...rollAmountFields(place, context),
      ],
      rollParts(place, context),
    ),
    menu: label('onlyWhen'),
  };
}

/** Each kind reads one value, so a new kind drops the value of the old one. */
function ofKind(row: PackRollModifier, kind: PackRollModifier['kind']): PackRollModifier {
  const next = { ...row, kind };
  delete next.amount;
  delete next.dice;
  delete next.basis;
  delete next.multiplier;
  if (kind === 'flat') return { ...next, amount: 1 };
  if (kind === 'dice') return { ...next, dice: '1d4' };
  if (kind === 'ability') return { ...next, basis: 'CHA' };
  return next;
}

function rollAmountFields(place: Place<PackRollModifier>, context: FormContext): FormField[] {
  const { label } = context;
  const { kind } = place.value;
  if (kind === 'flat') return [numberField(place, 'amount', label('amount'))];
  if (kind === 'dice')
    return [textField(place, 'dice', label('dice'), { placeholder: '1d4', dice: true })];
  if (kind === 'ability') {
    return [
      choiceField(place, 'basis', label('basis'), context.abilities),
      ...fractionFields(place, context),
    ];
  }
  if (kind === 'proficiency' || kind === 'level') return fractionFields(place, context);
  return [];
}

function fractionFields(place: Place<PackRollModifier>, { label }: FormContext): FormField[] {
  const whole = { numerator: 1, denominator: 1 };
  const fraction: Place<typeof whole> = {
    value: place.value.multiplier ?? whole,
    change: (update) =>
      place.change((row) => {
        const { numerator, denominator } = update(row.multiplier ?? whole);
        if (numerator === denominator) return withKey(row, 'multiplier', undefined);
        return { ...row, multiplier: { numerator, denominator } };
      }),
  };
  return [
    numberField(fraction, 'numerator', label('multiplierNumerator'), { min: 1, fallback: 1 }),
    numberField(fraction, 'denominator', label('multiplierDenominator'), { min: 1, fallback: 1 }),
  ];
}

function rollParts(place: Place<PackRollModifier>, context: FormContext): PartSpec[] {
  const { label, codes } = context;
  return [
    partOf(place, 'ability').field(
      () => 'STR',
      (at) => choiceField(at, 'ability', label('abilityFilter'), context.abilities),
    ),
    partOf(place, 'skill').field(
      () => '',
      (at) => choiceField(at, 'skill', label('skill'), context.rows('skill')),
    ),
    partOf(place, 'damageType').field(
      () => '',
      (at) => choiceField(at, 'damageType', label('damageType'), context.damageTypes),
    ),
    partOf(place, 'weaponRange').field(
      () => 'melee',
      (at) => choiceField(at, 'weaponRange', label('weaponRange'), codes(['melee', 'ranged'])),
    ),
    partOf(place, 'spell').group(
      { title: label('spellFilter') },
      () => ({}),
      (group) => formBody(spellFilterFields(group, context)),
    ),
    partOf(place, 'when').group(
      { title: label('when') },
      () => ({ kind: 'proficient' }),
      (group) => conditionBody(group, context),
    ),
    partOf(place, 'limit').field(
      () => 'turn',
      (at) => choiceField(at, 'limit', label('limit'), codes(['turn', 'rest'])),
    ),
    partOf(place, 'triggerText').field(
      () => '',
      (at) => textField(at, 'triggerText', label('triggerText'), { wide: true }),
    ),
    partOf(place, 'minAmount').field(
      () => 1,
      (at) => numberField(at, 'minAmount', label('minAmount')),
    ),
    partOf(place, 'byLevel').list({
      title: label('byLevel'),
      starts: [{ label: label('addLevelRow'), start: () => ({ level: 1 }) }],
      body: (row) =>
        formBody([
          numberField(row, 'level', label('level'), LEVELS),
          optionalNumber(row, 'amount', label('amount')),
          optionalText(row, 'dice', label('dice'), { placeholder: '1d6', dice: true }),
        ]),
    }),
  ];
}

/** The levels of a character or class. */
export const LEVELS = { min: 1, max: 20, fallback: 1 };

function spellFilterFields(place: Place<PackSpellFilter>, context: FormContext): FormField[] {
  const { label, codes } = context;
  const any = label('any');
  return [
    optionalToggle(place, 'cantrip', label('onlyCantrips')),
    optionalChoice(place, 'class', label('class'), context.rows('class'), any),
    optionalChoice(place, 'school', label('school'), codes(SPELL_SCHOOLS), any),
    optionalChoice(place, 'damageType', label('damageType'), context.damageTypes, any),
    optionalToggle(place, 'picked', label('pickedCantrips')),
  ];
}

type RollCondition = NonNullable<PackRollModifier['when']>;
type ScoreCondition = Extract<RollCondition, { kind: 'ability_at_least' }>;

function conditionBody(place: Place<RollCondition>, context: FormContext): FormBody {
  const { label, codes } = context;
  const kinds = ROLL_CONSTRAINTS.filter((kind) => kind !== 'always');
  const kind = kindField(place, 'kind', label('kind'), codes(kinds), (picked) =>
    newCondition(picked),
  );
  if (place.value.kind !== 'ability_at_least') return formBody([kind]);
  const score = place as unknown as Place<ScoreCondition>;
  return formBody([
    kind,
    choiceField(score, 'ability', label('whenAbility'), context.abilities),
    numberField(score, 'score', label('whenScore'), { min: 1, max: 30, fallback: 13 }),
  ]);
}

function newCondition(kind: RollCondition['kind']): RollCondition {
  if (kind === 'ability_at_least') return { kind, ability: 'STR', score: 13 };
  return { kind };
}

// ---- The smaller parts ----

export function damageModifierList(
  context: FormContext,
  heading?: string,
): ListSpec<PackDamageModifierRef> {
  const { label, codes } = context;
  return {
    title: label('damageModifiers'),
    heading,
    starts: [
      {
        label: label('addDamageModifier'),
        start: () => ({ damageType: '', relation: 'resistant' }),
      },
    ],
    body: (row) =>
      formBody([
        choiceField(row, 'damageType', label('damageType'), context.damageTypes),
        choiceField(row, 'relation', label('relation'), codes(DAMAGE_RELATIONS)),
        optionalText(row, 'conditionsNote', label('conditionsNote'), { wide: true }),
      ]),
  };
}

function armourClassBody(place: Place<PackEffectArmourClass>, context: FormContext): FormBody {
  const { label, codes } = context;
  const kind = kindField(
    place,
    'kind',
    label('kind'),
    codes(ARMOUR_CLASS_KINDS),
    (picked, { base }) => ({ kind: picked, base }),
  );
  const fields: FormField[] = [kind, numberField(place, 'base', label('baseAc'), { min: 0 })];
  if (place.value.kind === 'formula') {
    fields.push(manyField(place, 'abilities', label('abilities'), context.abilities));
  }
  return formBody([
    ...fields,
    noArmourField(place, context),
    optionalToggle(place, 'requiresNoShield', label('requiresNoShield')),
    optionalToggle(place, 'requiresNoHeavyArmour', label('requiresNoHeavyArmour')),
    optionalToggle(place, 'requiresArmour', label('requiresArmour')),
  ]);
}

/** A formula asks for no armour unless the entry says it does not. */
function noArmourField(place: Place<PackEffectArmourClass>, { label }: FormContext): ToggleField {
  const field = optionalToggle(place, 'requiresNoArmour', label('requiresNoArmour'));
  if (place.value.kind !== 'formula') return field;
  return {
    ...field,
    value: place.value.requiresNoArmour !== false,
    change: (on) => {
      if (on) return setKey(place, 'requiresNoArmour', undefined);
      return setKey(place, 'requiresNoArmour', false);
    },
  };
}

function speedBody(place: Place<PackEffectSpeed>, context: FormContext): FormBody {
  const { label, codes } = context;
  const kind = place.value.kind ?? 'walk';
  const fields: FormField[] = [
    { ...choiceField(place, 'kind', label('speedKind'), codes(SPEED_KINDS)), value: kind },
    numberField(place, 'speedDelta', label('speedDelta'), { step: 5 }),
  ];
  if (kind !== 'walk') {
    fields.push(optionalNumber(place, 'fixed', label('fixedSpeed'), { min: 0, step: 5 }));
    return formBody(fields);
  }
  fields.push(optionalNumber(place, 'multiplier', label('multiplier'), { min: 1 }));
  return formBody(fields, [
    partOf(place, 'byLevel').list({
      title: label('byLevel'),
      starts: [{ label: label('addLevelRow'), start: () => ({ level: 1, speedDelta: 10 }) }],
      body: (row) =>
        formBody([
          numberField(row, 'level', label('level'), LEVELS),
          numberField(row, 'speedDelta', label('speedDelta'), { step: 5 }),
        ]),
    }),
  ]);
}

function rechargeBody(place: Place<PackRecharge>, context: FormContext): FormBody {
  const { label, codes } = context;
  return formBody(
    [
      choiceField(place, 'interval', label('interval'), codes(RECHARGE_INTERVALS)),
      numberField(place, 'usesMax', label('usesMax'), { min: 0 }),
      optionalNumber(place, 'shortRestReturns', label('shortRestReturns'), { min: 0 }),
    ],
    [
      partOf(place, 'levelBonuses').list({
        title: label('byLevel'),
        starts: [{ label: label('addLevelRow'), start: () => ({ classLevel: 1, usesBonus: 1 }) }],
        body: (row) =>
          formBody([
            numberField(row, 'classLevel', label('classLevel'), LEVELS),
            numberField(row, 'usesBonus', label('usesBonus')),
          ]),
      }),
    ],
  );
}

// ---- Special rules ----

type TraitValue = 'amount' | 'ability' | 'spell' | 'resource';

/** What each rule reads beside its name. */
const TRAIT_VALUES: Record<EffectTraitKind, TraitValue[]> = {
  reroll_ones: [],
  proficient_check_minimum: ['amount'],
  score_floor: ['ability'],
  concentration_advantage: [],
  death_save_twenty: ['amount'],
  heal_slot_bonus: ['amount'],
  heal_maximum: ['resource'],
  heal_caster_bonus: ['amount'],
  long_rest_inspiration: [],
  spell_recall: [],
  spell_die: ['spell', 'amount'],
  pact_weapon: [],
  pact_weapon_attacks: ['amount'],
};

const TRAIT_STARTS: Record<TraitValue, Partial<PackEffectTrait>> = {
  amount: { amount: 1 },
  ability: { ability: 'STR' },
  spell: { spell: '' },
  resource: {},
};

function traitBody(place: Place<PackEffectTrait>, context: FormContext): FormBody {
  const { label, t } = context;
  const options = Object.entries(TRAIT_LABELS).map(([value, key]) => ({
    value,
    label: t({ key }),
  }));
  const kind: FormField = {
    ...kindField(place, 'kind', label('trait'), options, (picked) => newTrait(picked)),
    wide: true,
  };
  const fields: Record<TraitValue, () => FormField> = {
    amount: () => numberField(place, 'amount', label('amount'), { min: 1 }),
    ability: () => choiceField(place, 'ability', label('ability'), context.abilities),
    spell: () => choiceField(place, 'spell', label('spell'), context.rows('spell')),
    resource: () =>
      optionalChoice(
        place,
        'resource',
        label('resource'),
        context.rows('resource'),
        label('anySpell'),
      ),
  };
  return formBody([kind, ...TRAIT_VALUES[place.value.kind].map((name) => fields[name]())]);
}

function newTrait(kind: EffectTraitKind): PackEffectTrait {
  const starts = TRAIT_VALUES[kind].map((name) => TRAIT_STARTS[name]);
  return Object.assign({ kind }, ...starts) as PackEffectTrait;
}
