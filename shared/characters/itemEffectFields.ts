import type {
  PackConditionModifier,
  PackDamageModifierRef,
  PackEffect,
  PackEffectArmourClass,
  PackEffectSpeed,
  PackRollModifier,
  PackSense,
} from '../models/ContentPack';
import {
  ARMOUR_CLASS_KINDS,
  DAMAGE_RELATIONS,
  OVERRIDE_ACTIONS,
  OVERRIDE_ACTIVATIONS,
  RECHARGE_INTERVALS,
  ROLL_CONSTRAINTS,
  ROLL_KINDS,
  ROLL_LIMITS,
  SENSE_KINDS,
  SIZES,
  SPEED_KINDS,
  type ItemFormOptions,
} from '../models/CustomItem';
import type { Translate } from '../packs/diagnostics';
import * as edits from './itemDraft';
import {
  abilityOptions,
  choiceField,
  codeOptions,
  label,
  manyField,
  numberField,
  optionalChoice,
  optionalNumber,
  optionalText,
  refOptions,
  section,
  textField,
  toggleField,
  type ItemAdd,
  type ItemEntry,
  type ItemField,
  type ItemRow,
  type ItemSection,
} from './itemFieldKinds';

/** Which effect of the draft is being described, and how to say things. */
interface Context {
  effect: PackEffect;
  ei: number;
  full: boolean;
  options: ItemFormOptions;
  t: Translate;
}

export function effectEntry(context: Context): ItemEntry {
  const { effect, ei, t } = context;
  const sections = effectSections(context);
  return {
    key: effect.key,
    title: effect.name || label(t, 'homebrew.itemForm.unnamed'),
    summary: sections
      .filter((part) => part.count > 0 && part.title !== null)
      .map((part) => `${part.title}: ${part.count}`)
      .join(' · '),
    remove: edits.removeEffect(ei),
    fields: headFields(context),
    sections,
  };
}

function headFields({ effect, ei, t }: Context): ItemField[] {
  return [
    textField(label(t, 'homebrew.itemForm.effectName'), effect.name, (name) =>
      edits.patchEffect(ei, { name })
    ),
    numberField(label(t, 'homebrew.itemForm.baseValue'), effect.baseValue, (baseValue) =>
      edits.patchEffect(ei, { baseValue })
    ),
    optionalText(
      label(t, 'homebrew.itemForm.effectDescription'),
      effect.description,
      (description) => edits.patchEffect(ei, { description }),
      { wide: true, multiline: true }
    ),
  ];
}

function effectSections(context: Context): ItemSection[] {
  const common = [abilitySection(context), rollSection(context), rechargeSection(context)];
  if (!context.full) return common;
  return [
    ...common,
    speedSection(context),
    senseSection(context),
    grantsSection(context),
    conditionSection(context),
    damageSection(context),
    overrideSection(context),
    armourClassSection(context),
  ];
}

function effectRow(
  context: Context,
  list: keyof edits.EffectRows,
  at: number,
  fields: ItemField[],
  more: { adds?: ItemAdd[]; rows?: ItemRow[] } = {}
): ItemRow {
  const { adds = [], rows = [] } = more;
  return { title: null, fields, adds, rows, remove: edits.removeEffectRow(context.ei, list, at) };
}

function addRow(context: Context, list: keyof edits.EffectRows, text: string): ItemAdd[] {
  return [{ label: text, edit: edits.addEffectRow(context.ei, list) }];
}

// ---- ability modifiers ----

function abilitySection(context: Context): ItemSection {
  const { effect, t } = context;
  return section('abilityModifiers', label(t, 'homebrew.itemForm.abilityModifiers'), {
    adds: addRow(context, 'modifiers', label(t, 'homebrew.itemForm.addAbilityModifier')),
    rows: (effect.modifiers ?? []).map((_row, at) =>
      effectRow(context, 'modifiers', at, abilityFields(context, at))
    ),
  });
}

function abilityFields({ effect, ei, full, options, t }: Context, at: number): ItemField[] {
  const row = effect.modifiers![at];
  const patch = (change: Partial<typeof row>) => edits.patchEffectRow(ei, 'modifiers', at, change);
  const fields = [
    choiceField(
      label(t, 'homebrew.itemForm.ability'),
      row.ability,
      abilityOptions(options.abilities),
      (ability) => patch({ ability })
    ),
    numberField(label(t, 'homebrew.itemForm.amount'), row.amount, (amount) => patch({ amount })),
    numberField(
      label(t, 'homebrew.itemForm.maxScore'),
      row.maxScore ?? 20,
      (maxScore) => patch({ maxScore }),
      { min: 1, max: 30, fallback: 20 }
    ),
  ];
  if (!full) return fields;
  return [
    ...fields,
    optionalNumber(
      label(t, 'homebrew.itemForm.maxDelta'),
      row.maxDelta,
      (maxDelta) => patch({ maxDelta }),
      { min: 1 }
    ),
    toggleField(
      label(t, 'homebrew.itemForm.setsToPersonalMax'),
      row.setsToPersonalMax === true,
      (setsToPersonalMax) => patch({ setsToPersonalMax })
    ),
  ];
}

// ---- roll modifiers ----

function rollSection(context: Context): ItemSection {
  const { effect, t } = context;
  return section('rollModifiers', label(t, 'homebrew.itemForm.rollModifiers'), {
    adds: addRow(context, 'rollModifiers', label(t, 'homebrew.itemForm.addRollModifier')),
    rows: (effect.rollModifiers ?? []).map((row, at) => rollRow(context, row, at)),
  });
}

function rollRow(context: Context, row: PackRollModifier, at: number): ItemRow {
  const fields = rollFields(context, row, at);
  if (!context.full) return effectRow(context, 'rollModifiers', at, fields);
  const add = {
    label: label(context.t, 'homebrew.itemForm.addLevelRow'),
    edit: edits.addRollLevel(context.ei, at),
  };
  return effectRow(context, 'rollModifiers', at, [...fields, ...ruleFields(context, row, at)], {
    adds: [add],
    rows: (row.byLevel ?? []).map((level, li) => rollLevelRow(context, level, at, li)),
  });
}

function rollFields({ ei, options, t }: Context, row: PackRollModifier, at: number): ItemField[] {
  const patch = (change: Partial<PackRollModifier>) =>
    edits.patchEffectRow(ei, 'rollModifiers', at, change);
  const fields = [
    choiceField(
      label(t, 'homebrew.itemForm.scope'),
      row.scope,
      codeOptions(options.rollScopes),
      (scope) => patch({ scope })
    ),
    choiceField(label(t, 'homebrew.itemForm.kind'), row.kind, codeOptions(ROLL_KINDS), (kind) =>
      edits.setRollKind(ei, at, kind)
    ),
    numberField(label(t, 'homebrew.itemForm.amount'), row.amount ?? 0, (amount) =>
      patch({ amount })
    ),
  ];
  if (row.kind === 'dice') {
    fields.push(
      optionalText(label(t, 'homebrew.itemForm.dice'), row.dice, (dice) => patch({ dice }), {
        placeholder: '1d4',
      })
    );
  }
  // `none` is the absence of a limit.
  fields.push(
    optionalChoice(
      label(t, 'homebrew.itemForm.limit'),
      row.limit,
      edits.codeLabel('none'),
      codeOptions(ROLL_LIMITS.filter((limit) => limit !== 'none')),
      (limit) => patch({ limit })
    )
  );
  return fields;
}

/** The parts of a roll modifier only the whole surface shows. */
function ruleFields(context: Context, row: PackRollModifier, at: number): ItemField[] {
  const { ei, options, t } = context;
  const patch = (change: Partial<PackRollModifier>) =>
    edits.patchEffectRow(ei, 'rollModifiers', at, change);
  const any = label(t, 'homebrew.itemForm.any');
  return [
    optionalChoice(
      label(t, 'homebrew.itemForm.damageType'),
      row.damageType,
      any,
      damageOptions(context),
      (damageType) => patch({ damageType })
    ),
    optionalChoice(
      label(t, 'homebrew.itemForm.abilityFilter'),
      row.ability,
      any,
      abilityOptions(options.abilities),
      (ability) => patch({ ability })
    ),
    ...basisFields(context, row, at),
    ...fractionFields(context, row, at),
    choiceField(
      label(t, 'homebrew.itemForm.when'),
      row.when?.kind ?? 'always',
      codeOptions(ROLL_CONSTRAINTS),
      (kind) => edits.setRollCondition(ei, at, kind)
    ),
    ...conditionFields(context, row, at),
    optionalText(
      label(t, 'homebrew.itemForm.triggerText'),
      row.triggerText,
      (triggerText) => patch({ triggerText }),
      { wide: true }
    ),
  ];
}

function basisFields({ ei, options, t }: Context, row: PackRollModifier, at: number): ItemField[] {
  if (row.kind !== 'ability') return [];
  return [
    choiceField(
      label(t, 'homebrew.itemForm.basis'),
      row.basis,
      abilityOptions(options.abilities),
      (basis) => edits.patchEffectRow(ei, 'rollModifiers', at, { basis })
    ),
  ];
}

function fractionFields({ ei, t }: Context, row: PackRollModifier, at: number): ItemField[] {
  const fraction = {
    numerator: row.multiplier?.numerator ?? 1,
    denominator: row.multiplier?.denominator ?? 1,
  };
  const end = (name: keyof typeof fraction, text: string) =>
    numberField(
      text,
      fraction[name],
      (value) =>
        edits.patchEffectRow(ei, 'rollModifiers', at, {
          multiplier: { ...fraction, [name]: value },
        }),
      { min: 1, fallback: 1 }
    );
  return [
    end('numerator', label(t, 'homebrew.itemForm.multiplierNumerator')),
    end('denominator', label(t, 'homebrew.itemForm.multiplierDenominator')),
  ];
}

function conditionFields(
  { ei, options, t }: Context,
  row: PackRollModifier,
  at: number
): ItemField[] {
  if (row.when?.kind !== 'ability_at_least') return [];
  return [
    choiceField(
      label(t, 'homebrew.itemForm.whenAbility'),
      row.when.ability,
      abilityOptions(options.abilities),
      (ability) => edits.patchConditionAbility(ei, at, ability)
    ),
    numberField(
      label(t, 'homebrew.itemForm.whenScore'),
      row.when.score,
      (score) => edits.patchConditionScore(ei, at, score),
      { min: 1, max: 30, fallback: 13 }
    ),
  ];
}

function rollLevelRow(
  { ei, t }: Context,
  level: NonNullable<PackRollModifier['byLevel']>[number],
  at: number,
  li: number
): ItemRow {
  const patch = (change: Partial<typeof level>) => edits.patchRollLevel(ei, at, li, change);
  return {
    title: null,
    fields: [
      numberField(
        label(t, 'homebrew.itemForm.level'),
        level.level,
        (value) => patch({ level: value }),
        { min: 1, max: 20, fallback: 1 }
      ),
      optionalNumber(label(t, 'homebrew.itemForm.amount'), level.amount, (amount) =>
        patch({ amount })
      ),
      optionalText(label(t, 'homebrew.itemForm.dice'), level.dice, (dice) => patch({ dice })),
    ],
    adds: [],
    rows: [],
    remove: edits.removeRollLevel(ei, at, li),
  };
}

// ---- recharge ----

function rechargeSection(context: Context): ItemSection {
  const { effect, ei, full, t } = context;
  const title = label(t, 'homebrew.itemForm.recharge');
  const toggle = toggleField(
    label(t, 'homebrew.itemForm.hasRecharge'),
    effect.recharge !== undefined,
    (on) => edits.toggleRecharge(ei, on)
  );
  const fields = [toggle, ...rechargeFields(context)];
  const { recharge } = effect;
  if (recharge === undefined || !full) return section('recharge', title, { fields });
  return section('recharge', title, {
    fields,
    adds: [{ label: label(t, 'homebrew.itemForm.addLevelRow'), edit: edits.addRechargeLevel(ei) }],
    rows: (recharge.levelBonuses ?? []).map((_level, at) => rechargeLevelRow(context, at)),
  });
}

function rechargeFields({ effect, ei, t }: Context): ItemField[] {
  const { recharge } = effect;
  if (recharge === undefined) return [];
  return [
    choiceField(
      label(t, 'homebrew.itemForm.interval'),
      recharge.interval,
      codeOptions(RECHARGE_INTERVALS),
      (interval) => edits.patchRecharge(ei, { interval })
    ),
    numberField(
      label(t, 'homebrew.itemForm.usesMax'),
      recharge.usesMax,
      (usesMax) => edits.patchRecharge(ei, { usesMax }),
      { min: 0 }
    ),
    optionalNumber(
      label(t, 'homebrew.itemForm.shortRestReturns'),
      recharge.shortRestReturns,
      (shortRestReturns) => edits.patchRecharge(ei, { shortRestReturns }),
      { min: 0 }
    ),
  ];
}

function rechargeLevelRow({ effect, ei, t }: Context, at: number): ItemRow {
  const level = effect.recharge!.levelBonuses![at];
  return {
    title: null,
    fields: [
      numberField(
        label(t, 'homebrew.itemForm.classLevel'),
        level.classLevel,
        (classLevel) => edits.patchRechargeLevel(ei, at, { classLevel }),
        { min: 1, fallback: 1 }
      ),
      numberField(label(t, 'homebrew.itemForm.usesBonus'), level.usesBonus, (usesBonus) =>
        edits.patchRechargeLevel(ei, at, { usesBonus })
      ),
    ],
    adds: [],
    rows: [],
    remove: edits.removeRechargeLevel(ei, at),
  };
}

// ---- speeds and senses ----

function speedSection(context: Context): ItemSection {
  const { effect, t } = context;
  return section('speeds', label(t, 'homebrew.itemForm.speeds'), {
    adds: addRow(context, 'speeds', label(t, 'homebrew.itemForm.addSpeed')),
    rows: (effect.speeds ?? []).map((row, at) => speedRow(context, row, at)),
  });
}

function speedRow(context: Context, row: PackEffectSpeed, at: number): ItemRow {
  const { ei, t } = context;
  const kind = row.kind ?? 'walk';
  const patch = (change: Partial<PackEffectSpeed>) =>
    edits.patchEffectRow(ei, 'speeds', at, change);
  const fields = [
    choiceField(label(t, 'homebrew.itemForm.speedKind'), kind, codeOptions(SPEED_KINDS), (value) =>
      patch({ kind: value })
    ),
    numberField(label(t, 'homebrew.itemForm.speedDelta'), row.speedDelta, (speedDelta) =>
      patch({ speedDelta })
    ),
  ];
  const adds: ItemAdd[] = [];
  if (kind === 'walk') {
    adds.push({
      label: label(t, 'homebrew.itemForm.addLevelRow'),
      edit: edits.addSpeedLevel(ei, at),
    });
  }
  return effectRow(context, 'speeds', at, fields, {
    adds,
    rows: (row.byLevel ?? []).map((level, li) => speedLevelRow(context, level, at, li)),
  });
}

function speedLevelRow(
  { ei, t }: Context,
  level: NonNullable<PackEffectSpeed['byLevel']>[number],
  at: number,
  li: number
): ItemRow {
  return {
    title: null,
    fields: [
      numberField(
        label(t, 'homebrew.itemForm.level'),
        level.level,
        (value) => edits.patchSpeedLevel(ei, at, li, { level: value }),
        { min: 1, max: 20, fallback: 1 }
      ),
      numberField(label(t, 'homebrew.itemForm.speedDelta'), level.speedDelta, (speedDelta) =>
        edits.patchSpeedLevel(ei, at, li, { speedDelta })
      ),
    ],
    adds: [],
    rows: [],
    remove: edits.removeSpeedLevel(ei, at, li),
  };
}

function senseSection(context: Context): ItemSection {
  const { effect, t } = context;
  return section('senses', label(t, 'homebrew.itemForm.senses'), {
    adds: addRow(context, 'senses', label(t, 'homebrew.itemForm.addSense')),
    rows: (effect.senses ?? []).map((row, at) =>
      effectRow(context, 'senses', at, senseFields(context, row, at))
    ),
  });
}

function senseFields({ ei, t }: Context, row: PackSense, at: number): ItemField[] {
  const patch = (change: Partial<PackSense>) => edits.patchEffectRow(ei, 'senses', at, change);
  return [
    choiceField(
      label(t, 'homebrew.itemForm.senseKind'),
      row.kind,
      codeOptions(SENSE_KINDS),
      (kind) => patch({ kind })
    ),
    numberField(
      label(t, 'homebrew.itemForm.rangeFeet'),
      row.rangeFeet,
      (rangeFeet) => patch({ rangeFeet }),
      { min: 1, fallback: 1 }
    ),
  ];
}

// ---- what the effect grants outright ----

/** Untitled: the fields follow one another with no heading of their own. */
function grantsSection(context: Context): ItemSection {
  return section('grants', null, {
    fields: [...numberGrants(context), ...listGrants(context)],
  });
}

function numberGrants({ effect, ei, t }: Context): ItemField[] {
  return [
    optionalNumber(
      label(t, 'homebrew.itemForm.critThreshold'),
      effect.crit?.threshold,
      (threshold) => edits.setCrit(ei, threshold),
      { min: 1, max: 20 }
    ),
    optionalNumber(
      label(t, 'homebrew.itemForm.extraActions'),
      effect.extraActions,
      (extraActions) => edits.patchEffect(ei, { extraActions }),
      { min: 1 }
    ),
    optionalChoice(
      label(t, 'homebrew.itemForm.size'),
      effect.size,
      label(t, 'homebrew.itemForm.none'),
      codeOptions(SIZES),
      (size) => edits.patchEffect(ei, { size })
    ),
  ];
}

function listGrants({ effect, ei, options, t }: Context): ItemField[] {
  return [
    manyField(
      label(t, 'homebrew.itemForm.weaponProperties'),
      effect.weaponProperties,
      codeOptions(options.properties),
      (weaponProperties) => edits.patchEffect(ei, { weaponProperties })
    ),
    manyField(
      label(t, 'homebrew.itemForm.saveProficiencies'),
      effect.saveProficiencies,
      abilityOptions(options.abilities),
      (saveProficiencies) => edits.patchEffect(ei, { saveProficiencies })
    ),
    manyField(
      label(t, 'homebrew.itemForm.languages'),
      effect.languages,
      refOptions(options.languages),
      (languages) => edits.patchEffect(ei, { languages }),
      { wide: true }
    ),
  ];
}

// ---- conditions, damage and overrides ----

function conditionSection(context: Context): ItemSection {
  const { effect, t } = context;
  return section('conditionModifiers', label(t, 'homebrew.itemForm.conditionModifiers'), {
    adds: addRow(context, 'conditionModifiers', label(t, 'homebrew.itemForm.addConditionModifier')),
    rows: (effect.conditionModifiers ?? []).map((row, at) =>
      effectRow(context, 'conditionModifiers', at, conditionRowFields(context, row, at))
    ),
  });
}

function conditionRowFields(
  { ei, options, t }: Context,
  row: PackConditionModifier,
  at: number
): ItemField[] {
  const patch = (change: Partial<PackConditionModifier>) =>
    edits.patchEffectRow(ei, 'conditionModifiers', at, change);
  return [
    choiceField(
      label(t, 'homebrew.itemForm.condition'),
      row.condition,
      refOptions(options.conditions),
      (condition) => patch({ condition })
    ),
    choiceField(
      label(t, 'homebrew.itemForm.relation'),
      row.relation,
      codeOptions(DAMAGE_RELATIONS),
      (relation) => patch({ relation })
    ),
  ];
}

function damageSection(context: Context): ItemSection {
  const { effect, ei, t } = context;
  return section('damageModifiers', label(t, 'homebrew.itemForm.effectDamageModifiers'), {
    adds: addRow(context, 'damageModifiers', label(t, 'homebrew.itemForm.addDamageModifier')),
    rows: (effect.damageModifiers ?? []).map((row, at) => {
      const patch = (change: Partial<PackDamageModifierRef>) =>
        edits.patchEffectRow(ei, 'damageModifiers', at, change);
      return effectRow(context, 'damageModifiers', at, damageModifierFields(context, row, patch));
    }),
  });
}

/** The pair an item and an effect both use to resist a damage type. */
export function damageModifierFields(
  context: { options: ItemFormOptions; t: Translate },
  row: PackDamageModifierRef,
  patch: (change: Partial<PackDamageModifierRef>) => edits.ItemEdit
): ItemField[] {
  const { t } = context;
  return [
    choiceField(
      label(t, 'homebrew.itemForm.damageType'),
      row.damageType,
      damageOptions(context),
      (damageType) => patch({ damageType })
    ),
    choiceField(
      label(t, 'homebrew.itemForm.relation'),
      row.relation,
      codeOptions(DAMAGE_RELATIONS),
      (relation) => patch({ relation })
    ),
  ];
}

export function damageOptions({ options, t }: { options: ItemFormOptions; t: Translate }) {
  return options.damageTypes.map((type) => ({
    value: type,
    label: edits.damageTypeLabel(type, t),
  }));
}

function overrideSection(context: Context): ItemSection {
  const { effect, t } = context;
  return section('actionOverrides', label(t, 'homebrew.itemForm.actionOverrides'), {
    adds: addRow(context, 'actionOverrides', label(t, 'homebrew.itemForm.addActionOverride')),
    rows: (effect.actionOverrides ?? []).map((_row, at) =>
      effectRow(context, 'actionOverrides', at, overrideFields(context, at))
    ),
  });
}

function overrideFields({ effect, ei, t }: Context, at: number): ItemField[] {
  const row = effect.actionOverrides![at];
  const patch = (change: Partial<typeof row>) =>
    edits.patchEffectRow(ei, 'actionOverrides', at, change);
  return [
    choiceField(
      label(t, 'homebrew.itemForm.action'),
      row.action,
      codeOptions(OVERRIDE_ACTIONS),
      (action) => patch({ action })
    ),
    choiceField(
      label(t, 'homebrew.itemForm.activation'),
      row.activation,
      codeOptions(OVERRIDE_ACTIVATIONS),
      (activation) => patch({ activation })
    ),
  ];
}

// ---- armour class ----

function armourClassSection(context: Context): ItemSection {
  const { effect, ei, t } = context;
  const toggle = toggleField(
    label(t, 'homebrew.itemForm.hasArmourClass'),
    effect.armourClass !== undefined,
    (on) => edits.toggleArmourClass(ei, on)
  );
  const fields = [toggle, ...armourClassFields(context)];
  return section('armourClass', label(t, 'homebrew.itemForm.armourClass'), { fields });
}

function armourClassFields({ effect, ei, options, t }: Context): ItemField[] {
  const { armourClass } = effect;
  if (armourClass === undefined) return [];
  const patch = (change: Partial<PackEffectArmourClass>) => edits.patchArmourClass(ei, change);
  const requires = (
    name: 'requiresNoArmour' | 'requiresNoShield' | 'requiresNoHeavyArmour',
    text: string
  ) => toggleField(text, armourClass[name] === true, (on) => patch({ [name]: on }));
  return [
    choiceField(
      label(t, 'homebrew.itemForm.kind'),
      armourClass.kind,
      codeOptions(ARMOUR_CLASS_KINDS),
      (kind) => patch({ kind })
    ),
    numberField(label(t, 'homebrew.itemForm.baseAc'), armourClass.base, (base) => patch({ base })),
    manyField(
      label(t, 'homebrew.itemForm.abilities'),
      armourClass.abilities,
      abilityOptions(options.abilities),
      (abilities) => patch({ abilities })
    ),
    requires('requiresNoArmour', label(t, 'homebrew.itemForm.requiresNoArmour')),
    requires('requiresNoShield', label(t, 'homebrew.itemForm.requiresNoShield')),
    requires('requiresNoHeavyArmour', label(t, 'homebrew.itemForm.requiresNoHeavyArmour')),
  ];
}
