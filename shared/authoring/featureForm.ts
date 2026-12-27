import type {
  FeatureChoiceKind,
  PackFeature,
  PackFeatureChoice,
  PackFeatureChoiceOption,
  PackFreeSpell,
  PackGrantedSpell,
  PackInvocationChoice,
  Ref,
} from '../models/ContentPack';
import { FEATURE_CHOICE_KINDS } from '../models/ContentPack';
import type { OptionTable } from '../models/Authoring';
import {
  ARMOUR_TYPES,
  CANTRIP_NEEDS,
  CHOICE_CHANGES,
  FREE_CASTS,
  RESOURCE_TERM_KINDS,
  RECOVERY_EVENTS,
  REST_USES,
  SPELL_POOLS,
  SPELL_SCHOOLS,
} from '../models/CustomItem';
import type { PackResource, PackResourceRecovery, PackResourceTerm } from '../models/Sheet';
import { newKey } from '../packs/copyEntry';
import { actionList, amountFields } from './actionForm';
import { spellLevelText, type FormContext } from './context';
import { damageModifierList, effectList, LEVELS } from './effectForm';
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
  type FormBody,
  type FormField,
  type KeysTo,
  type ListSpec,
  type ManyField,
  type PartSpec,
  type Place,
} from './form';

/** Where a feature sits, for the parts only some owners have. */
export interface FeatureOwner {
  /** The feature opens at a level of its class. */
  levels: boolean;
  /** Only a subclass feature may take the place of a class feature. */
  subclass?: boolean;
}

export function featureList(
  context: FormContext,
  owner: FeatureOwner,
  heading?: string,
): ListSpec<PackFeature> {
  const { label } = context;
  return {
    title: label('features'),
    heading,
    starts: [{ label: label('addFeature'), start: () => newFeature(owner) }],
    card: (feature) => ({
      title: feature.name || label('unnamed'),
      summary: featureSummary(feature, context, owner),
      group: levelGroup(feature, context, owner),
    }),
    order: byLevelThenName,
    body: (place) => featureBody(place, context, owner),
  };
}

function byLevelThenName(a: PackFeature, b: PackFeature): number {
  return (a.level ?? 0) - (b.level ?? 0) || a.name.localeCompare(b.name);
}

function newFeature({ levels }: FeatureOwner): PackFeature {
  if (levels) return { key: newKey(), name: '', description: '', level: 1 };
  return { key: newKey(), name: '', description: '', level: null };
}

/** Twenty closed features are only readable by the level that opens them. */
function levelGroup(
  { level }: PackFeature,
  { t }: FormContext,
  { levels }: FeatureOwner,
): string | undefined {
  if (!levels || level === null) return undefined;
  return t({ key: 'authoring.levelNumber', values: { level } });
}

function featureSummary(feature: PackFeature, context: FormContext, owner: FeatureOwner): string {
  return shownTitles(featureParts(readOnlyPlace(feature), context, owner));
}

function featureBody(
  place: Place<PackFeature>,
  context: FormContext,
  owner: FeatureOwner,
): FormBody {
  const { label } = context;
  const fields: FormField[] = [
    textField(place, 'name', label('name'), { required: true, wide: !owner.levels }),
  ];
  if (owner.levels) {
    fields.push(optionalNumber(place, 'level', label('level'), { min: 1, max: 20, empty: null }));
  }
  fields.push(
    textField(place, 'description', label('description'), { wide: true, multiline: true }),
  );
  return formBody(fields, featureParts(place, context, owner));
}

function featureParts(
  place: Place<PackFeature>,
  context: FormContext,
  owner: FeatureOwner,
): PartSpec[] {
  const { label, codes, vocabulary } = context;
  const changes = label('headingChanges');
  const uses = label('headingUses');
  const picks = label('headingPicks');
  return [
    partOf(place, 'effects').list(effectList(context, changes)),
    partOf(place, 'damageModifiers').list(damageModifierList(context, changes)),
    partOf(place, 'armourTypes').field(
      () => [],
      (at) => manyField(at, 'armourTypes', label('armourTraining'), codes(ARMOUR_TYPES)),
      changes,
    ),
    partOf(place, 'weaponCategories').field(
      () => [],
      (at) =>
        manyField(at, 'weaponCategories', label('weaponTraining'), codes(vocabulary.categories)),
      changes,
    ),
    partOf(place, 'actions').list(actionList(context, uses)),
    partOf(place, 'resources').list(resourceList(context, uses)),
    ...spellParts(place, context),
    partOf(place, 'choices').list(choiceList(context, picks)),
    partOf(place, 'options').list({
      ...featureList(context, { levels: false }, picks),
      title: label('options'),
      starts: [
        {
          label: label('addOption'),
          start: () => ({ ...newFeature(owner), level: place.value.level }),
        },
      ],
    }),
    ...levelParts(place, context, owner),
  ];
}

function spellParts(place: Place<PackFeature>, context: FormContext): PartSpec[] {
  const { label, codes } = context;
  const heading = label('headingSpells');
  return [
    partOf(place, 'grantedSpells').list({
      title: label('grantedSpells'),
      heading,
      starts: [
        {
          label: label('addSpell'),
          start: () => ({ spell: '', grantLevel: null, replaceable: false }),
        },
      ],
      body: (row) => grantedSpellBody(row, context),
    }),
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
    partOf(place, 'preparedChange').field(
      () => 'short_rest_one',
      (at) => choiceField(at, 'preparedChange', label('preparedChange'), codes(['short_rest_one'])),
      heading,
    ),
  ];
}

function levelParts(
  place: Place<PackFeature>,
  context: FormContext,
  { subclass = false }: FeatureOwner,
): PartSpec[] {
  if (!subclass) return [];
  const { label } = context;
  const heading = label('headingLevels');
  return (['replaces', 'expands'] as const).map((key) =>
    partOf(place, key).field(
      () => '',
      (at) => choiceField(at, key, label(key), context.rows('feature')),
      heading,
    ),
  );
}

function grantedSpellBody(place: Place<PackGrantedSpell>, context: FormContext): FormBody {
  const { label } = context;
  const fields: FormField[] = [
    choiceField(place, 'spell', label('spell'), context.rows('spell')),
    optionalNumber(place, 'grantLevel', label('fromLevel'), { min: 1, max: 20, empty: null }),
    {
      kind: 'toggle',
      key: 'replaceable',
      label: label('replaceable'),
      value: place.value.replaceable,
      change: (on) => setKey(place, 'replaceable', on),
    },
  ];
  if (place.value.replaceable) {
    fields.push(
      optionalChoice(place, 'swapClass', label('swapClass'), context.rows('class'), label('none')),
    );
  }
  return formBody(fields);
}

export function freeSpellList(context: FormContext, heading?: string): ListSpec<PackFreeSpell> {
  const { label, codes } = context;
  return {
    title: label('freeSpells'),
    heading,
    starts: [{ label: label('addSpell'), start: () => ({ spell: '', interval: 'long_rest' }) }],
    body: (row) =>
      formBody([
        choiceField(row, 'spell', label('spell'), context.rows('spell')),
        choiceField(row, 'interval', label('interval'), codes(REST_USES)),
        optionalChoice(row, 'resource', label('resource'), context.rows('resource'), label('none')),
      ]),
  };
}

// ---- Resources ----

export function resourceList(context: FormContext, heading?: string): ListSpec<PackResource> {
  const { label, code } = context;
  return {
    title: label('resources'),
    heading,
    starts: [
      {
        label: label('addResource'),
        start: () => ({
          key: newKey(),
          name: '',
          max: [{ kind: 'constant', amount: 1 }],
          recovery: [{ event: 'long_rest' }],
        }),
      },
    ],
    card: (resource) => ({
      title: resource.name || label('unnamed'),
      summary: resource.recovery.map(({ event }) => code(event)).join(' · '),
    }),
    body: (place) => resourceBody(place, context),
  };
}

function resourceBody(place: Place<PackResource>, context: FormContext): FormBody {
  const { label } = context;
  return formBody(
    [textField(place, 'name', label('name'), { required: true, wide: true })],
    [
      partOf(place, 'max').list({ ...termList(context), title: label('usesMax'), needed: true }),
      partOf(place, 'recovery').list({
        title: label('recovery'),
        needed: true,
        starts: [{ label: label('addRecovery'), start: () => ({ event: 'long_rest' }) }],
        body: (row) => recoveryBody(row, context),
      }),
      partOf(place, 'maxByLevel').list({
        title: label('usesByLevel'),
        starts: [{ label: label('addLevelRow'), start: () => ({ level: 1, max: 1 }) }],
        body: (row) =>
          formBody([
            numberField(row, 'level', label('level'), LEVELS),
            numberField(row, 'max', label('usesMax'), { min: 0 }),
          ]),
      }),
      partOf(place, 'minimum').field(
        () => 1,
        (at) => numberField(at, 'minimum', label('minimumUses'), { min: 0 }),
      ),
      partOf(place, 'useDice').field(
        () => '1d6',
        (at) => textField(at, 'useDice', label('useDice'), { required: true, dice: true }),
      ),
    ],
  );
}

/** What is added up to make a number of uses. */
function termList(context: FormContext): ListSpec<PackResourceTerm> {
  const { label } = context;
  return {
    title: label('amount'),
    starts: [{ label: label('addTerm'), start: () => ({ kind: 'constant', amount: 1 }) }],
    body: (row) => termBody(row, context),
  };
}

function termBody(place: Place<PackResourceTerm>, context: FormContext): FormBody {
  const { label, codes } = context;
  const { kind } = place.value;
  const fields: FormField[] = [
    kindField(place, 'kind', label('kind'), codes(RESOURCE_TERM_KINDS), (picked) =>
      newTerm(picked),
    ),
    ...amountFields(place, kind, context),
  ];
  if (kind === 'manual') return formBody([...fields, optionalText(place, 'note', label('note'))]);
  if (kind === 'constant') return formBody(fields);
  return formBody([
    ...fields,
    optionalNumber(place, 'multiplier', label('multiplier'), { min: 1 }),
  ]);
}

function newTerm(kind: PackResourceTerm['kind']): PackResourceTerm {
  if (kind === 'constant') return { kind, amount: 1 };
  return { kind };
}

function recoveryBody(place: Place<PackResourceRecovery>, context: FormContext): FormBody {
  const { label, codes } = context;
  return {
    ...formBody(
      [
        choiceField(place, 'event', label('recoveryEvent'), codes(RECOVERY_EVENTS)),
        optionalNumber(place, 'amount', label('usesBack'), { min: 1 }),
      ],
      [
        partOf(place, 'fromLevel').field(
          () => 1,
          (at) => numberField(at, 'fromLevel', label('fromLevel'), LEVELS),
        ),
        partOf(place, 'upTo').field(
          () => 1,
          (at) => numberField(at, 'upTo', label('upTo'), { min: 1, fallback: 1 }),
        ),
        partOf(place, 'terms').list(termList(context)),
        partOf(place, 'restDice').field(
          () => '1d4',
          (at) => textField(at, 'restDice', label('restDice'), { required: true, dice: true }),
        ),
      ],
    ),
    menu: label('moreAboutIt'),
  };
}

// ---- Picks ----

export function choiceList(context: FormContext, heading?: string): ListSpec<PackFeatureChoice> {
  const { label, code } = context;
  return {
    title: label('choices'),
    heading,
    starts: [
      { label: label('addChoice'), start: () => ({ key: newKey(), kind: 'skill', choose: 1 }) },
    ],
    card: ({ kind, choose }) => ({ title: code(`choice_${kind}`), summary: countText(choose) }),
    body: (place) => choiceBody(place, context),
  };
}

function countText(choose: number | undefined): string {
  if (choose === undefined) return '';
  return `× ${choose}`;
}

/** The name an option of each kind goes under in the file, and its table. */
const OPTION_NAMES: Record<FeatureChoiceKind, OptionName[]> = {
  skill: ['skill'],
  skill_expertise: ['skill'],
  tool: ['tool'],
  language: ['language'],
  origin_feat: ['feat'],
  ability: ['ability'],
  spell: ['spell'],
  spellbook: ['spell'],
  feature_option: ['feature'],
  invocation: ['invocation'],
  metamagic: ['metamagic'],
  fighting_style: ['feat'],
  skill_or_tool: ['skill', 'tool'],
  known_cantrip: [],
};

type OptionName =
  | 'ability'
  | Extract<
      OptionTable,
      'skill' | 'tool' | 'language' | 'feat' | 'spell' | 'feature' | 'invocation' | 'metamagic'
    >;

const SPELL_KINDS: readonly string[] = ['spell', 'spellbook', 'known_cantrip'];

function choiceBody(place: Place<PackFeatureChoice>, context: FormContext): FormBody {
  const { label } = context;
  const kinds = FEATURE_CHOICE_KINDS.map((kind) => ({
    value: kind,
    label: context.code(`choice_${kind}`),
  }));
  const kind = kindField(place, 'kind', label('choiceKind'), kinds, (picked, { key, choose }) => ({
    key,
    kind: picked,
    choose,
  }));
  return formBody(
    [kind, optionalNumber(place, 'choose', label('choose'), { min: 1 })],
    [
      ...optionParts(place, context),
      ...spellChoiceParts(place, context),
      ...abilityChoiceParts(place, context),
      ...countParts(place, context),
    ],
  );
}

function optionParts(place: Place<PackFeatureChoice>, context: FormContext): PartSpec[] {
  const names = OPTION_NAMES[place.value.kind as FeatureChoiceKind] ?? [];
  if (names.length === 0) return [];
  return [
    partOf(place, 'options').field(
      () => [],
      (at) => optionsField(at, names, context),
    ),
  ];
}

/** The options as `skill:ref`, since a list may mix two kinds. An option of
 *  another kind, such as a text, stays as it was. */
function optionsField(
  place: Place<PackFeatureChoice>,
  names: OptionName[],
  context: FormContext,
): ManyField {
  const rows = place.value.options ?? [];
  const isListed = (row: PackFeatureChoiceOption) => names.some((name) => name in row);
  return {
    kind: 'many',
    key: 'options',
    label: context.label('onlyThese'),
    value: rows.filter(isListed).map(optionValue),
    options: names.flatMap((name) =>
      optionRows(name, context).map((row) => ({ ...row, value: `${name}:${row.value}` })),
    ),
    change: (values) =>
      place.change((choice) => {
        const others = (choice.options ?? []).filter((row) => !isListed(row));
        return { ...choice, options: [...others, ...values.map(optionOf)] };
      }),
  };
}

function optionRows(name: OptionName, context: FormContext) {
  if (name === 'ability') return context.abilities;
  return context.rows(name);
}

function optionValue(row: PackFeatureChoiceOption): string {
  const [[name, ref]] = Object.entries(row) as [[string, Ref]];
  return `${name}:${ref}`;
}

function optionOf(value: string): PackFeatureChoiceOption {
  const at = value.indexOf(':');
  return { [value.slice(0, at)]: value.slice(at + 1) } as unknown as PackFeatureChoiceOption;
}

function spellChoiceParts(place: Place<PackFeatureChoice>, context: FormContext): PartSpec[] {
  if (!SPELL_KINDS.includes(place.value.kind)) return [];
  const { label, codes } = context;
  return [
    partOf(place, 'pool').field(
      () => 'any_class',
      (at) => choiceField(at, 'pool', label('spellPool'), codes(SPELL_POOLS)),
    ),
    partOf(place, 'spellClass').field(
      () => '',
      (at) => choiceField(at, 'spellClass', label('spellClass'), context.rows('class')),
    ),
    partOf(place, 'spellClasses').field(
      () => [],
      (at) => manyField(at, 'spellClasses', label('spellClasses'), context.rows('class')),
    ),
    partOf(place, 'spellSchool').field(
      () => 'evocation',
      (at) => choiceField(at, 'spellSchool', label('school'), codes(SPELL_SCHOOLS)),
    ),
    partOf(place, 'minSpellLevel').field(
      () => 1,
      (at) => spellLevelField(at, 'minSpellLevel', label('minSpellLevel'), context),
    ),
    partOf(place, 'maxSpellLevel').field(
      () => 1,
      (at) => spellLevelField(at, 'maxSpellLevel', label('maxSpellLevel'), context),
    ),
    partOf(place, 'ritualOnly').field(
      () => true,
      (at) => optionalToggle(at, 'ritualOnly', label('ritualOnly')),
    ),
    partOf(place, 'invocation').group(
      { title: label('withInvocation') },
      () => ({ ref: '' }),
      (group) => invocationChoiceBody(group, context),
    ),
  ];
}

const SPELL_LEVELS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

export function spellLevelField<T>(
  place: Place<T>,
  key: KeysTo<T, number>,
  text: string,
  { t }: FormContext,
): FormField {
  return {
    kind: 'choice',
    key,
    label: text,
    value: String(place.value[key]),
    options: SPELL_LEVELS.map((level) => ({
      value: String(level),
      label: spellLevelText(level, t),
    })),
    change: (picked) => setKey(place, key, Number(picked) as T[typeof key]),
  };
}

function invocationChoiceBody(place: Place<PackInvocationChoice>, context: FormContext): FormBody {
  const { label, codes } = context;
  return formBody([
    choiceField(place, 'ref', label('withInvocation'), context.rows('invocation')),
    optionalChoice(
      place,
      'cantripNeeds',
      label('cantripNeeds'),
      codes(CANTRIP_NEEDS),
      label('none'),
    ),
    optionalToggle(place, 'unpreparedOnly', label('unpreparedOnly')),
    optionalToggle(place, 'everyRest', label('everyRest')),
  ]);
}

function abilityChoiceParts(place: Place<PackFeatureChoice>, context: FormContext): PartSpec[] {
  if (place.value.kind !== 'ability') return [];
  const { label } = context;
  return [
    partOf(place, 'abilityBonus').field(
      () => 1,
      (at) => numberField(at, 'abilityBonus', label('abilityBonus'), { min: 1, fallback: 1 }),
    ),
    partOf(place, 'abilityMax').field(
      () => 20,
      (at) => numberField(at, 'abilityMax', label('maxScore'), { min: 1, max: 30, fallback: 20 }),
    ),
  ];
}

function countParts(place: Place<PackFeatureChoice>, context: FormContext): PartSpec[] {
  const { label, codes } = context;
  return [
    partOf(place, 'counts').list({
      title: label('chooseByLevel'),
      starts: [{ label: label('addLevelRow'), start: () => ({ level: 1, count: 1 }) }],
      body: (row) =>
        formBody([
          numberField(row, 'level', label('level'), LEVELS),
          numberField(row, 'count', label('choose'), { min: 0 }),
        ]),
    }),
    partOf(place, 'countBasis').field(
      () => 'proficiency',
      (at) => choiceField(at, 'countBasis', label('countBasis'), codes(['level', 'proficiency'])),
    ),
    partOf(place, 'change').field(
      () => 'level_up',
      (at) => choiceField(at, 'change', label('choiceChange'), codes(CHOICE_CHANGES)),
    ),
  ];
}
