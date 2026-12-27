import {
  ACTIVATIONS,
  AMOUNT_KINDS,
  ATTACK_PROFICIENCIES,
  COST_KINDS,
  DURATION_EXPIRY,
  DURATION_KINDS,
  MITIGATION_OPERATIONS,
  MITIGATION_TRIGGERS,
  REROLL_BONUS_KINDS,
  REST_TRIGGERS,
  REST_USES,
  SLOT_BUDGET_KINDS,
  SLOT_POOLS,
  STEP_KINDS,
} from '../models/CustomItem';
import type { AbilityCode, PackAbilityDamage, PackDuration, Ref } from '../models/ContentPack';
import type {
  PackAbilityAction,
  PackAbilityCost,
  PackAbilityStep,
  PackActionMitigation,
  PackActionReroll,
  PackActionSlotRestore,
  PackStepBonus,
  PackStepDice,
} from '../models/Sheet';
import { newKey } from '../packs/copyEntry';
import type { FormContext } from './context';
import { LEVELS } from './effectForm';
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
  setKey,
  summaryOf,
  textField,
  toggleField,
  type FormBody,
  type FormField,
  type ListSpec,
  type PartSpec,
  type Place,
} from './form';

/** The list of actions, on every record that carries them. */
export function actionList(context: FormContext, heading?: string): ListSpec<PackAbilityAction> {
  const { label } = context;
  return {
    title: label('actions'),
    heading,
    starts: [
      {
        label: label('addAction'),
        start: () => ({ key: newKey(), name: '', activation: 'action' }),
      },
    ],
    card: (action) => ({
      title: action.name || label('unnamed'),
      summary: actionSummary(action, context),
    }),
    body: (place) => actionBody(place, context),
  };
}

/** How it is used, and what its steps do. */
function actionSummary({ activation, steps = [] }: PackAbilityAction, context: FormContext) {
  return summaryOf([context.code(activation), ...steps.map((step) => stepSummary(step, context))]);
}

function stepSummary(step: PackAbilityStep, { code }: FormContext): string {
  if ('dice' in step && step.dice !== undefined) return `${step.dice} ${code(step.kind)}`;
  return code(step.kind);
}

function actionBody(place: Place<PackAbilityAction>, context: FormContext): FormBody {
  const { label, codes } = context;
  return formBody(
    [
      textField(place, 'name', label('name'), { required: true, wide: true }),
      choiceField(place, 'activation', label('activation'), codes(ACTIVATIONS)),
    ],
    [...whenParts(place, context), ...costParts(place, context), ...resultParts(place, context)],
  );
}

function whenParts(place: Place<PackAbilityAction>, context: FormContext): PartSpec[] {
  const { label, codes } = context;
  const heading = label('headingWhen');
  return [
    partOf(place, 'trigger').field(
      () => 'long_rest',
      (at) => choiceField(at, 'trigger', label('restTrigger'), codes(REST_TRIGGERS)),
      heading,
    ),
    partOf(place, 'oncePer').field(
      () => 'long_rest',
      (at) => choiceField(at, 'oncePer', label('oncePer'), codes(REST_USES)),
      heading,
    ),
    partOf(place, 'minLevel').field(
      () => 1,
      (at) => numberField(at, 'minLevel', label('fromLevel'), LEVELS),
      heading,
    ),
    partOf(place, 'maxLevel').field(
      () => 20,
      (at) => numberField(at, 'maxLevel', label('toLevel'), LEVELS),
      heading,
    ),
    partOf(place, 'whenDown').field(
      () => true,
      (at) => toggleField(at, 'whenDown', label('whenDown')),
      heading,
    ),
    partOf(place, 'whileActive').field(
      () => '',
      (at) => choiceField(at, 'whileActive', label('whileActive'), context.rows('effect')),
      heading,
    ),
    partOf(place, 'invocation').field(
      () => '',
      (at) => choiceField(at, 'invocation', label('withInvocation'), context.rows('invocation')),
      heading,
    ),
  ];
}

function costParts(place: Place<PackAbilityAction>, context: FormContext): PartSpec[] {
  const { label } = context;
  const heading = label('headingCost');
  return [
    partOf(place, 'costs').list({
      title: label('costs'),
      heading,
      starts: [
        { label: label('addCost'), start: () => ({ kind: 'resource', resource: '', amount: 1 }) },
      ],
      body: (row) => costBody(row, context),
    }),
    partOf(place, 'spendOnSuccess').field(
      () => true,
      (at) => toggleField(at, 'spendOnSuccess', label('spendOnSuccess')),
      heading,
    ),
  ];
}

const NEW_COSTS: Record<PackAbilityCost['kind'], () => PackAbilityCost> = {
  resource: () => ({ kind: 'resource', resource: '', amount: 1 }),
  spell_slot: () => ({ kind: 'spell_slot', level: 1, amount: 1 }),
  use: () => ({ kind: 'use', amount: 1 }),
};

function costBody(place: Place<PackAbilityCost>, context: FormContext): FormBody {
  const { label, codes } = context;
  const fields: FormField[] = [
    kindField(place, 'kind', label('costKind'), codes(COST_KINDS), (kind) => NEW_COSTS[kind]()),
  ];
  if (place.value.kind === 'resource') {
    const cost = place as unknown as Place<{ resource: Ref }>;
    fields.push(choiceField(cost, 'resource', label('resource'), context.rows('resource')));
  }
  if (place.value.kind === 'spell_slot') {
    const cost = place as unknown as Place<{ level: number; pool?: 'pact' }>;
    fields.push(
      numberField(cost, 'level', label('slotLevel'), { min: 1, max: 9, fallback: 1 }),
      optionalChoice(cost, 'pool', label('pool'), codes(['pact']), label('any')),
    );
  }
  const amount = place as unknown as Place<{ amount?: number }>;
  fields.push(numberField(amount, 'amount', label('amount'), { min: 1, fallback: 1 }));
  return formBody(fields);
}

function resultParts(place: Place<PackAbilityAction>, context: FormContext): PartSpec[] {
  const { label } = context;
  const heading = label('headingResult');
  return [
    partOf(place, 'steps').list(stepList(context, heading)),
    partOf(place, 'mitigation').group(
      { title: label('mitigation'), heading },
      () => ({ trigger: 'damage', operation: 'half' }),
      (group) => formBody(mitigationFields(group, context)),
    ),
    partOf(place, 'reroll').group(
      { title: label('reroll'), heading },
      () => ({ trigger: 'save_failed', bonusKind: 'constant', amount: 0 }),
      (group) => formBody(rerollFields(group, context)),
    ),
    partOf(place, 'slotRestore').group(
      { title: label('slotRestore'), heading },
      () => ({ pool: 'spellcasting', budgetKind: 'half_level', class: '' }),
      (group) => formBody(slotRestoreFields(group, context)),
    ),
    partOf(place, 'ownSave').group(
      { title: label('ownSave'), heading },
      () => ({ ability: 'CON', dc: 10 }),
      (group) =>
        formBody([
          choiceField(group, 'ability', label('ability'), context.abilities),
          numberField(group, 'dc', label('dc'), { min: 1, fallback: 10 }),
          optionalNumber(group, 'dcPerUse', label('dcPerUse'), { min: 1 }),
        ]),
    ),
    partOf(place, 'note').field(
      () => '',
      (at) => textField(at, 'note', label('note'), { wide: true, multiline: true }),
      heading,
    ),
  ];
}

function mitigationFields(place: Place<PackActionMitigation>, context: FormContext): FormField[] {
  const { label, codes } = context;
  const fields: FormField[] = [
    choiceField(place, 'trigger', label('mitigationTrigger'), codes(MITIGATION_TRIGGERS)),
    choiceField(place, 'operation', label('mitigationOperation'), codes(MITIGATION_OPERATIONS)),
  ];
  if (place.value.operation === 'half') return fields;
  return [
    ...fields,
    optionalText(place, 'dice', label('dice'), { placeholder: '1d10', dice: true }),
    optionalAbility(place, 'ability', context),
    optionalClass(place, 'class', context),
    optionalNumber(place, 'multiplier', label('multiplier'), { min: 1 }),
  ];
}

function rerollFields(place: Place<PackActionReroll>, context: FormContext): FormField[] {
  const { label, codes } = context;
  return [
    choiceField(place, 'bonusKind', label('bonusKind'), codes(REROLL_BONUS_KINDS)),
    ...amountFields(place, place.value.bonusKind, context),
  ];
}

function slotRestoreFields(place: Place<PackActionSlotRestore>, context: FormContext): FormField[] {
  const { label, codes } = context;
  const fields: FormField[] = [
    choiceField(place, 'pool', label('pool'), codes(SLOT_POOLS)),
    choiceField(place, 'budgetKind', label('budgetKind'), codes(SLOT_BUDGET_KINDS)),
  ];
  if (place.value.budgetKind === 'half_level') {
    fields.push(choiceField(place, 'class', label('class'), context.rows('class')));
  }
  return [
    ...fields,
    {
      kind: 'toggle',
      key: 'rounding',
      label: label('roundsUp'),
      value: place.value.rounding === 'up',
      change: (on) => {
        if (on) return setKey(place, 'rounding', 'up');
        return setKey(place, 'rounding', undefined);
      },
    },
    optionalNumber(place, 'maxSlotLevel', label('maxSlotLevel'), { min: 1, max: 9 }),
  ];
}

// ---- Amounts read from the character ----

interface Amount {
  amount?: number;
  ability?: AbilityCode;
  class?: Ref;
}

/** The one value an amount of this kind reads. */
export function amountFields<T extends Amount>(
  place: Place<T>,
  kind: string,
  context: FormContext,
): FormField[] {
  const at = place as unknown as Place<Amount>;
  if (kind === 'constant') return [numberField(at, 'amount', context.label('amount'))];
  if (kind === 'ability_modifier') {
    return [choiceField(at, 'ability', context.label('ability'), context.abilities)];
  }
  if (kind === 'class_level' || kind === 'half_level') {
    return [choiceField(at, 'class', context.label('class'), context.rows('class'))];
  }
  return [];
}

function optionalAbility<T extends { ability?: AbilityCode }>(
  place: Place<T>,
  key: 'ability',
  { label, abilities }: FormContext,
): FormField {
  const at = place as unknown as Place<{ ability?: AbilityCode }>;
  return optionalChoice(at, key, label('ability'), abilities, label('none'));
}

function optionalClass<T extends { class?: Ref }>(
  place: Place<T>,
  key: 'class',
  { label, rows }: FormContext,
): FormField {
  const at = place as unknown as Place<{ class?: Ref }>;
  return optionalChoice(at, key, label('class'), rows('class'), label('none'));
}

// ---- Steps ----

type StepKind = PackAbilityStep['kind'];
type StepOf<Kind extends StepKind> = Extract<PackAbilityStep, { kind: Kind }>;

const NEW_STEPS: { [Kind in StepKind]: () => StepOf<Kind> } = {
  attack: () => ({
    kind: 'attack',
    ability: 'STR',
    proficiency: 'weapon',
    damage: [{ dice: '', type: '' }],
  }),
  damage: () => ({ kind: 'damage', dice: '' }),
  heal: () => ({ kind: 'heal', dice: '' }),
  save: () => ({ kind: 'save', ability: 'DEX' }),
  check: () => ({ kind: 'check', ability: 'DEX' }),
  apply_effect: () => ({ kind: 'apply_effect' }),
  spend: () => ({ kind: 'spend', resource: '', amount: 1 }),
  regain: () => ({ kind: 'regain', resource: '', amount: 1 }),
  note: () => ({ kind: 'note', text: '' }),
};

function stepList(context: FormContext, heading: string): ListSpec<PackAbilityStep> {
  const { label, code } = context;
  return {
    title: label('steps'),
    heading,
    starts: STEP_KINDS.map((kind) => ({ label: code(kind), start: NEW_STEPS[kind] })),
    card: (step) => ({ title: code(step.kind), summary: stepDetail(step, context) }),
    body: (place) => stepBody(place, context),
  };
}

function stepDetail(step: PackAbilityStep, context: FormContext): string {
  if (step.kind === 'note') return step.text;
  if ('dice' in step) return step.dice ?? '';
  if (step.kind === 'attack') return step.damage.map(({ dice }) => dice).join(' + ');
  if (step.kind === 'apply_effect') return step.name ?? '';
  if (step.kind === 'spend' || step.kind === 'regain') return '';
  return context.t({ key: `ability.${step.ability}` });
}

type StepBodies = {
  [Kind in StepKind]: (place: Place<StepOf<Kind>>, context: FormContext) => FormBody;
};

const STEP_BODIES: StepBodies = {
  attack: attackBody,
  damage: damageBody,
  heal: healBody,
  save: saveBody,
  check: checkBody,
  apply_effect: applyBody,
  spend: spendBody,
  regain: regainBody,
  note: noteBody,
};

function stepBody(place: Place<PackAbilityStep>, context: FormContext): FormBody {
  const body = STEP_BODIES[place.value.kind] as (
    place: Place<PackAbilityStep>,
    context: FormContext,
  ) => FormBody;
  return { ...body(place, context), menu: context.label('moreAboutIt') };
}

function attackBody(place: Place<StepOf<'attack'>>, context: FormContext): FormBody {
  const { label, codes } = context;
  return formBody(
    [
      choiceField(place, 'ability', label('ability'), context.abilities),
      choiceField(place, 'proficiency', label('proficiency'), codes(ATTACK_PROFICIENCIES)),
      optionalNumber(place, 'bonus', label('attackBonus')),
      optionalText(place, 'label', label('label')),
    ],
    [partOf(place, 'damage').list({ ...damageList(context), needed: true })],
  );
}

/** Dice and the damage type each deals. */
export function damageList(context: FormContext, heading?: string): ListSpec<PackAbilityDamage> {
  const { label } = context;
  return {
    title: label('damage'),
    heading,
    starts: [{ label: label('addDamage'), start: () => ({ dice: '', type: '' }) }],
    body: (row) =>
      formBody([
        textField(row, 'dice', label('dice'), { placeholder: '1d8', dice: true, required: true }),
        choiceField(row, 'type', label('damageType'), context.damageTypes),
      ]),
  };
}

function damageBody(place: Place<StepOf<'damage'>>, context: FormContext): FormBody {
  const { label } = context;
  return formBody(
    [
      textField(place, 'dice', label('dice'), { placeholder: '2d6', dice: true, required: true }),
      optionalChoice(place, 'type', label('damageType'), context.damageTypes, label('weaponType')),
      optionalText(place, 'label', label('label')),
    ],
    [
      partOf(place, 'types').field(
        () => [],
        (at) => manyField(at, 'types', label('damageTypes'), context.damageTypes),
      ),
      bonusPart(place, context),
      stepDicePart(place, context),
      partOf(place, 'diceAbility').field(
        () => 'WIS',
        (at) => choiceField(at, 'diceAbility', label('diceAbility'), context.abilities),
      ),
    ],
  );
}

function healBody(place: Place<StepOf<'heal'>>, context: FormContext): FormBody {
  const { label, codes } = context;
  return formBody(
    [
      textField(place, 'dice', label('dice'), { placeholder: '2d4', dice: true, required: true }),
      optionalChoice(
        place,
        'target',
        label('healTarget'),
        codes(['self', 'other']),
        label('asked'),
      ),
      optionalText(place, 'label', label('label')),
      optionalToggle(place, 'temporary', label('temporary')),
    ],
    [bonusPart(place, context), stepDicePart(place, context)],
  );
}

function bonusPart<T extends { bonus?: PackStepBonus }>(
  place: Place<T>,
  context: FormContext,
): PartSpec {
  const { label, codes } = context;
  const at = place as unknown as Place<{ bonus?: PackStepBonus }>;
  return partOf(at, 'bonus').group(
    { title: label('stepBonus') },
    () => ({ kind: 'constant', amount: 1 }),
    (group) =>
      formBody([
        choiceField(group, 'kind', label('bonusKind'), codes(AMOUNT_KINDS)),
        ...amountFields(group, group.value.kind, context),
        optionalNumber(group, 'multiplier', label('multiplier'), { min: 1 }),
        optionalChoice(
          group,
          'plusAbility',
          label('plusAbility'),
          context.abilities,
          label('none'),
        ),
      ]),
  );
}

function stepDicePart<T extends { byLevel?: PackStepDice[] }>(
  place: Place<T>,
  { label }: FormContext,
): PartSpec {
  const at = place as unknown as Place<{ byLevel?: PackStepDice[] }>;
  return partOf(at, 'byLevel').list({
    title: label('diceByLevel'),
    starts: [{ label: label('addLevelRow'), start: () => ({ level: 1, dice: '' }) }],
    body: (row) =>
      formBody([
        numberField(row, 'level', label('level'), LEVELS),
        textField(row, 'dice', label('dice'), { placeholder: '2d6', dice: true, required: true }),
      ]),
  });
}

function saveBody(place: Place<StepOf<'save'>>, context: FormContext): FormBody {
  const { label } = context;
  return formBody([
    choiceField(place, 'ability', label('ability'), context.abilities),
    optionalNumber(place, 'dc', label('dc'), { min: 1 }),
    optionalChoice(place, 'dcAbility', label('dcAbility'), context.abilities, label('none')),
    optionalText(place, 'label', label('label')),
  ]);
}

function checkBody(place: Place<StepOf<'check'>>, context: FormContext): FormBody {
  const { label } = context;
  return formBody([
    choiceField(place, 'ability', label('ability'), context.abilities),
    optionalChoice(place, 'skill', label('skill'), context.rows('skill'), label('none')),
    optionalNumber(place, 'dc', label('dc'), { min: 1 }),
    optionalText(place, 'label', label('label')),
  ]);
}

function applyBody(place: Place<StepOf<'apply_effect'>>, context: FormContext): FormBody {
  const { label } = context;
  const none = label('none');
  return formBody(
    [
      optionalChoice(place, 'effect', label('effect'), context.rows('effect'), none),
      optionalText(place, 'name', label('shownAs')),
      optionalChoice(place, 'condition', label('condition'), context.rows('condition'), none),
      optionalToggle(place, 'concentration', label('concentration')),
    ],
    [
      partOf(place, 'duration').group(
        { title: label('duration') },
        () => ({ kind: 'minutes', amount: 1 }),
        (group) => durationBody(group, context),
      ),
      partOf(place, 'note').field(
        () => '',
        (at) => textField(at, 'note', label('note'), { wide: true }),
      ),
    ],
  );
}

const COUNTED: readonly PackDuration['kind'][] = ['rounds', 'minutes', 'hours'];

function durationBody(place: Place<PackDuration>, context: FormContext): FormBody {
  const { label, codes } = context;
  const kind = kindField(
    place,
    'kind',
    label('durationKind'),
    codes(DURATION_KINDS),
    (picked, row) => ofDuration(row, picked),
  );
  if (!COUNTED.includes(place.value.kind)) return formBody([kind]);
  return formBody(
    [
      kind,
      numberField(place, 'amount', label('amount'), { min: 1, fallback: 1 }),
      optionalChoice(place, 'expiresOn', label('expiresOn'), codes(DURATION_EXPIRY), label('none')),
    ],
    [
      partOf(place, 'amountByLevel').list({
        title: label('byLevel'),
        starts: [{ label: label('addLevelRow'), start: () => ({ level: 1, amount: 1 }) }],
        body: (row) =>
          formBody([
            numberField(row, 'level', label('level'), LEVELS),
            numberField(row, 'amount', label('amount'), { min: 1, fallback: 1 }),
          ]),
      }),
    ],
  );
}

/** Only a counted duration has an amount. */
function ofDuration(row: PackDuration, kind: PackDuration['kind']): PackDuration {
  if (COUNTED.includes(kind)) return { amount: 1, ...row, kind };
  const next = { ...row, kind };
  delete next.amount;
  delete next.amountByLevel;
  return next;
}

function spendBody(place: Place<StepOf<'spend'>>, context: FormContext): FormBody {
  const { label } = context;
  return formBody([
    choiceField(place, 'resource', label('resource'), context.rows('resource')),
    numberField(place, 'amount', label('amount'), { min: 1, fallback: 1 }),
  ]);
}

function regainBody(place: Place<StepOf<'regain'>>, context: FormContext): FormBody {
  const { label, codes } = context;
  const kind = place.value.amountKind ?? 'constant';
  const fields: FormField[] = [
    choiceField(place, 'resource', label('resource'), context.rows('resource')),
    {
      ...kindField(place, 'amountKind', label('amount'), codes(AMOUNT_KINDS), (picked, step) => {
        if (picked === kind) return step;
        return newRegain(step.resource, picked);
      }),
      value: kind,
    },
  ];
  if (kind === 'constant') {
    fields.push(numberField(place, 'amount', label('number'), { min: 1, fallback: 1 }));
  }
  if (kind === 'ability_modifier') {
    fields.push(choiceField(place, 'amountAbility', label('ability'), context.abilities));
  }
  if (kind === 'class_level' || kind === 'half_level') {
    fields.push(choiceField(place, 'amountClass', label('class'), context.rows('class')));
  }
  return formBody(fields);
}

function newRegain(
  resource: Ref,
  amountKind: NonNullable<StepOf<'regain'>['amountKind']>,
): StepOf<'regain'> {
  if (amountKind === 'constant') return { kind: 'regain', resource, amount: 1 };
  return { kind: 'regain', resource, amountKind };
}

function noteBody(place: Place<StepOf<'note'>>, context: FormContext): FormBody {
  const { label } = context;
  return formBody(
    [
      textField(place, 'text', label('text'), { wide: true, multiline: true, required: true }),
      optionalText(place, 'dice', label('dice'), { placeholder: '1d6', dice: true }),
    ],
    [stepDicePart(place, context)],
  );
}
