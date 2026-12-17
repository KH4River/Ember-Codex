import type { MessageKey } from '../i18n/en';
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
  type CustomItemInput,
  type ItemFormOptions,
} from '../models/CustomItem';
import type { PackAbilityAction, PackAbilityCost, PackAbilityStep } from '../models/Sheet';
import type { Translate } from '../packs/diagnostics';
import * as edits from './itemDraft';
import { damageOptions } from './itemEffectFields';
import {
  abilityOptions,
  choiceField,
  codeOptions,
  label,
  numberField,
  optionalChoice,
  optionalNumber,
  optionalText,
  refOptions,
  section,
  textField,
  toggleField,
  type ItemEntry,
  type ItemField,
  type ItemRow,
  type ItemSection,
} from './itemFieldKinds';

/** Which action of the draft is being described, and how to say things. */
interface Context {
  draft: CustomItemInput;
  action: PackAbilityAction;
  ai: number;
  full: boolean;
  options: ItemFormOptions;
  t: Translate;
}

type StepOf<Kind extends PackAbilityStep['kind']> = Extract<PackAbilityStep, { kind: Kind }>;

export function actionEntry(context: Context): ItemEntry {
  const { action, ai, t } = context;
  return {
    key: action.key,
    title: action.name || label(t, 'homebrew.itemForm.unnamed'),
    summary: actionSummary(action),
    remove: edits.removeAction(ai),
    fields: [
      textField(label(t, 'homebrew.itemForm.actionName'), action.name, (name) =>
        edits.patchAction(ai, { name })
      ),
    ],
    sections: actionSections(context),
  };
}

/** Its activation and the kinds of its steps. */
function actionSummary(action: PackAbilityAction): string {
  const activation = edits.codeLabel(action.activation);
  const kinds = (action.steps ?? []).map((step) => edits.codeLabel(step.kind));
  if (kinds.length === 0) return activation;
  return `${activation} · ${kinds.join(', ')}`;
}

function actionSections(context: Context): ItemSection[] {
  const timing = timingSection(context);
  const costs = costSection(context);
  const steps = stepSection(context);
  if (!context.full) return [timing, costs, steps];
  return [
    timing,
    costs,
    mitigationSection(context),
    rerollSection(context),
    slotRestoreSection(context),
    steps,
  ];
}

// ---- timing ----

function timingSection(context: Context): ItemSection {
  const { action, ai, full, t } = context;
  const patch = (change: Partial<PackAbilityAction>) => edits.patchAction(ai, change);
  const fields = [
    choiceField(
      label(t, 'homebrew.itemForm.activation'),
      action.activation,
      codeOptions(ACTIVATIONS),
      (activation) => patch({ activation })
    ),
    optionalText(label(t, 'homebrew.itemForm.note'), action.note, (note) => patch({ note }), {
      wide: true,
    }),
  ];
  if (full) fields.push(...restFields(context));
  return section('timing', null, { fields });
}

function restFields({ action, ai, t }: Context): ItemField[] {
  const none = label(t, 'homebrew.itemForm.none');
  return [
    optionalChoice(
      label(t, 'homebrew.itemForm.trigger'),
      action.trigger,
      none,
      codeOptions(REST_TRIGGERS),
      (trigger) => edits.patchAction(ai, { trigger })
    ),
    optionalChoice(
      label(t, 'homebrew.itemForm.oncePer'),
      action.oncePer,
      none,
      codeOptions(REST_USES),
      (oncePer) => edits.patchAction(ai, { oncePer })
    ),
  ];
}

// ---- costs ----

function costSection(context: Context): ItemSection {
  const { action, ai, t } = context;
  return section('costs', label(t, 'homebrew.itemForm.costs'), {
    adds: [{ label: label(t, 'homebrew.itemForm.addCost'), edit: edits.addCost(ai) }],
    rows: (action.costs ?? []).map((cost, at) => ({
      title: null,
      fields: costFields(context, cost, at),
      adds: [],
      rows: [],
      remove: edits.removeCost(ai, at),
    })),
  });
}

function costFields({ ai, t }: Context, cost: PackAbilityCost, at: number): ItemField[] {
  const patch = (change: Partial<PackAbilityCost>) => edits.patchCost(ai, at, change);
  const fields = [
    choiceField(
      label(t, 'homebrew.itemForm.costKind'),
      cost.kind,
      codeOptions(COST_KINDS),
      (kind) => patch({ kind })
    ),
  ];
  if (cost.kind === 'resource') {
    fields.push(
      textField(
        label(t, 'homebrew.itemForm.resource'),
        cost.resource,
        (resource) => patch({ resource }),
        { wide: true }
      )
    );
  }
  if (cost.kind === 'spell_slot') {
    fields.push(
      numberField(
        label(t, 'homebrew.itemForm.slotLevel'),
        cost.level,
        (level) => patch({ level }),
        { min: 1, max: 9, fallback: 1 }
      )
    );
  }
  fields.push(
    numberField(
      label(t, 'homebrew.itemForm.amount'),
      cost.amount ?? 1,
      (amount) => patch({ amount }),
      { min: 1, fallback: 1 }
    )
  );
  return fields;
}

// ---- reactions and rests ----

function classChoice(
  { options, t }: Context,
  value: string | undefined,
  patch: (value: string | undefined) => edits.ItemEdit
): ItemField {
  return optionalChoice(
    label(t, 'homebrew.itemForm.class'),
    value,
    label(t, 'homebrew.itemForm.none'),
    refOptions(options.classes),
    patch
  );
}

function abilityChoice<Value extends string>(
  { options, t }: Context,
  value: Value | undefined,
  patch: (value: Value | undefined) => edits.ItemEdit
): ItemField {
  return optionalChoice(
    label(t, 'homebrew.itemForm.ability'),
    value,
    label(t, 'homebrew.itemForm.none'),
    abilityOptions(options.abilities),
    patch
  );
}

function switched(
  t: Translate,
  key: MessageKey,
  on: boolean,
  change: (on: boolean) => edits.ItemEdit
): ItemField {
  return toggleField(label(t, key), on, change);
}

function mitigationSection(context: Context): ItemSection {
  const { action, ai, t } = context;
  const toggle = switched(
    t,
    'homebrew.itemForm.hasMitigation',
    action.mitigation !== undefined,
    (on) => edits.toggleMitigation(ai, on)
  );
  return section('mitigation', label(t, 'homebrew.itemForm.mitigation'), {
    fields: [toggle, ...mitigationFields(context)],
  });
}

function mitigationFields(context: Context): ItemField[] {
  const { action, ai, t } = context;
  const { mitigation } = action;
  if (mitigation === undefined) return [];
  const patch = (change: Partial<typeof mitigation>) => edits.patchMitigation(ai, change);
  return [
    choiceField(
      label(t, 'homebrew.itemForm.mitigationTrigger'),
      mitigation.trigger,
      codeOptions(MITIGATION_TRIGGERS),
      (trigger) => patch({ trigger })
    ),
    choiceField(
      label(t, 'homebrew.itemForm.mitigationOperation'),
      mitigation.operation,
      codeOptions(MITIGATION_OPERATIONS),
      (operation) => patch({ operation })
    ),
    optionalText(label(t, 'homebrew.itemForm.dice'), mitigation.dice, (dice) => patch({ dice }), {
      placeholder: '1d10',
    }),
    abilityChoice(context, mitigation.ability, (ability) => patch({ ability })),
    classChoice(context, mitigation.class, (value) => patch({ class: value })),
    numberField(
      label(t, 'homebrew.itemForm.multiplier'),
      mitigation.multiplier ?? 1,
      (multiplier) => patch({ multiplier }),
      { min: 1, fallback: 1 }
    ),
  ];
}

function rerollSection(context: Context): ItemSection {
  const { action, ai, t } = context;
  const toggle = switched(t, 'homebrew.itemForm.hasReroll', action.reroll !== undefined, (on) =>
    edits.toggleReroll(ai, on)
  );
  return section('reroll', label(t, 'homebrew.itemForm.reroll'), {
    fields: [toggle, ...rerollFields(context)],
  });
}

function rerollFields(context: Context): ItemField[] {
  const { action, ai, t } = context;
  const { reroll } = action;
  if (reroll === undefined) return [];
  const patch = (change: Partial<typeof reroll>) => edits.patchReroll(ai, change);
  return [
    choiceField(
      label(t, 'homebrew.itemForm.bonusKind'),
      reroll.bonusKind,
      codeOptions(REROLL_BONUS_KINDS),
      (bonusKind) => patch({ bonusKind })
    ),
    optionalNumber(label(t, 'homebrew.itemForm.amount'), reroll.amount, (amount) =>
      patch({ amount })
    ),
    abilityChoice(context, reroll.ability, (ability) => patch({ ability })),
    classChoice(context, reroll.class, (value) => patch({ class: value })),
  ];
}

function slotRestoreSection(context: Context): ItemSection {
  const { action, ai, t } = context;
  const toggle = switched(
    t,
    'homebrew.itemForm.hasSlotRestore',
    action.slotRestore !== undefined,
    (on) => edits.toggleSlotRestore(ai, on)
  );
  return section('slotRestore', label(t, 'homebrew.itemForm.slotRestore'), {
    fields: [toggle, ...slotRestoreFields(context)],
  });
}

function slotRestoreFields(context: Context): ItemField[] {
  const { action, ai, t } = context;
  const restore = action.slotRestore;
  if (restore === undefined) return [];
  const patch = (change: Partial<typeof restore>) => edits.patchSlotRestore(ai, change);
  return [
    choiceField(label(t, 'homebrew.itemForm.pool'), restore.pool, codeOptions(SLOT_POOLS), (pool) =>
      patch({ pool })
    ),
    choiceField(
      label(t, 'homebrew.itemForm.budgetKind'),
      restore.budgetKind,
      codeOptions(SLOT_BUDGET_KINDS),
      (budgetKind) => patch({ budgetKind })
    ),
    classChoice(context, restore.class, (value) => patch({ class: value })),
    optionalNumber(
      label(t, 'homebrew.itemForm.maxSlotLevel'),
      restore.maxSlotLevel,
      (maxSlotLevel) => patch({ maxSlotLevel }),
      { min: 1, max: 9 }
    ),
  ];
}

// ---- steps ----

function stepSection(context: Context): ItemSection {
  const { action, ai, full, t } = context;
  return section('steps', label(t, 'homebrew.itemForm.steps'), {
    adds: edits.stepKindsShown(full).map((kind) => ({
      label: `+ ${edits.codeLabel(kind)}`,
      edit: edits.addStep(ai, kind),
    })),
    rows: (action.steps ?? []).map((step, at) => stepRow(context, step, at)),
  });
}

function stepRow(context: Context, step: PackAbilityStep, at: number): ItemRow {
  const row: ItemRow = {
    title: edits.codeLabel(step.kind),
    fields: stepFields(context, step, at),
    adds: [],
    rows: [],
    remove: edits.removeStep(context.ai, at),
  };
  if (step.kind !== 'attack') return row;
  const add = {
    label: label(context.t, 'homebrew.itemForm.addDamage'),
    edit: edits.addAttackDamage(context.ai, at),
  };
  return {
    ...row,
    adds: [add],
    rows: step.damage.map((_damage, li) => attackDamageRow(context, step, at, li)),
  };
}

function attackDamageRow(
  context: Context,
  step: StepOf<'attack'>,
  at: number,
  li: number
): ItemRow {
  const { ai, t } = context;
  const damage = step.damage[li];
  const patch = (change: Partial<typeof damage>) => edits.patchAttackDamage(ai, at, li, change);
  return {
    title: null,
    fields: [
      textField(label(t, 'homebrew.itemForm.dice'), damage.dice, (dice) => patch({ dice }), {
        placeholder: '1d8',
      }),
      choiceField(
        label(t, 'homebrew.itemForm.damageType'),
        damage.type,
        damageOptions(context),
        (type) => patch({ type })
      ),
    ],
    adds: [],
    rows: [],
    remove: edits.removeAttackDamage(ai, at, li),
  };
}

function stepFields(context: Context, step: PackAbilityStep, at: number): ItemField[] {
  if (step.kind === 'attack') return attackFields(context, step, at);
  if (step.kind === 'damage' || step.kind === 'heal') return rollStepFields(context, step, at);
  if (step.kind === 'save' || step.kind === 'check') return dcStepFields(context, step, at);
  if (step.kind === 'apply_effect') return applyFields(context, step, at);
  if (step.kind === 'spend' || step.kind === 'regain') return resourceFields(context, step, at);
  return [
    textField(
      label(context.t, 'homebrew.itemForm.noteText'),
      step.text,
      (text) => edits.patchStep(context.ai, at, ['note'], { text }),
      { wide: true }
    ),
  ];
}

function attackFields(
  { ai, options, t }: Context,
  step: StepOf<'attack'>,
  at: number
): ItemField[] {
  const patch = (change: Partial<StepOf<'attack'>>) => edits.patchStep(ai, at, ['attack'], change);
  return [
    choiceField(
      label(t, 'homebrew.itemForm.ability'),
      step.ability,
      abilityOptions(options.abilities),
      (ability) => patch({ ability })
    ),
    choiceField(
      label(t, 'homebrew.itemForm.proficiency'),
      step.proficiency ?? 'weapon',
      codeOptions(ATTACK_PROFICIENCIES),
      (proficiency) => patch({ proficiency })
    ),
    numberField(label(t, 'homebrew.itemForm.bonus'), step.bonus ?? 0, (bonus) => patch({ bonus })),
    optionalText(label(t, 'homebrew.itemForm.label'), step.label, (value) =>
      patch({ label: value })
    ),
  ];
}

function rollStepFields(
  context: Context,
  step: StepOf<'damage'> | StepOf<'heal'>,
  at: number
): ItemField[] {
  const { ai, full, t } = context;
  const patch = (change: { dice?: string; label?: string }) =>
    edits.patchStep(ai, at, ['damage', 'heal'], change);
  const fields = [
    textField(label(t, 'homebrew.itemForm.dice'), step.dice, (dice) => patch({ dice }), {
      placeholder: '2d4',
    }),
    ...typeFields(context, step, at),
    optionalText(label(t, 'homebrew.itemForm.label'), step.label, (value) =>
      patch({ label: value })
    ),
  ];
  if (!full) return fields;
  return [...fields, ...stepBonusFields(context, step, at)];
}

function typeFields(
  context: Context,
  step: StepOf<'damage'> | StepOf<'heal'>,
  at: number
): ItemField[] {
  if (step.kind !== 'damage') return [];
  return [
    choiceField(
      label(context.t, 'homebrew.itemForm.damageType'),
      step.type,
      damageOptions(context),
      (type) => edits.patchStep(context.ai, at, ['damage'], { type })
    ),
  ];
}

function stepBonusFields(
  context: Context,
  step: StepOf<'damage'> | StepOf<'heal'>,
  at: number
): ItemField[] {
  const { ai, t } = context;
  const { bonus } = step;
  const toggle = switched(t, 'homebrew.itemForm.stepBonus', bonus !== undefined, (on) =>
    edits.toggleStepBonus(ai, at, on)
  );
  if (bonus === undefined) return [toggle];
  const patch = (change: Partial<typeof bonus>) => edits.patchStepBonus(ai, at, change);
  return [
    toggle,
    choiceField(
      label(t, 'homebrew.itemForm.bonusKind'),
      bonus.kind,
      codeOptions(AMOUNT_KINDS),
      (kind) => patch({ kind })
    ),
    optionalNumber(label(t, 'homebrew.itemForm.amount'), bonus.amount, (amount) =>
      patch({ amount })
    ),
    abilityChoice(context, bonus.ability, (ability) => patch({ ability })),
    classChoice(context, bonus.class, (value) => patch({ class: value })),
  ];
}

function dcStepFields(
  context: Context,
  step: StepOf<'save'> | StepOf<'check'>,
  at: number
): ItemField[] {
  const { ai, full, options, t } = context;
  const patch = (change: { ability?: StepOf<'save'>['ability']; dc?: number }) =>
    edits.patchStep(ai, at, ['save', 'check'], change);
  const fields = [
    choiceField(
      label(t, 'homebrew.itemForm.ability'),
      step.ability,
      abilityOptions(options.abilities),
      (ability) => patch({ ability })
    ),
    optionalNumber(label(t, 'homebrew.itemForm.dc'), step.dc, (dc) => patch({ dc }), { min: 1 }),
  ];
  if (!full) return fields;
  return [...fields, fullDcField(context, step, at)];
}

/** A save may take its DC from an ability; a check may name a skill. */
function fullDcField(
  { ai, options, t }: Context,
  step: StepOf<'save'> | StepOf<'check'>,
  at: number
): ItemField {
  if (step.kind === 'save') {
    return optionalChoice(
      label(t, 'homebrew.itemForm.dcAbility'),
      step.dcAbility,
      label(t, 'homebrew.itemForm.none'),
      abilityOptions(options.abilities),
      (dcAbility) => edits.patchStep(ai, at, ['save'], { dcAbility })
    );
  }
  return optionalText(
    label(t, 'homebrew.itemForm.skill'),
    step.skill,
    (skill) => edits.patchStep(ai, at, ['check'], { skill }),
    { wide: true }
  );
}

function applyFields(context: Context, step: StepOf<'apply_effect'>, at: number): ItemField[] {
  const { draft, ai, full, t } = context;
  const patch = (change: Partial<StepOf<'apply_effect'>>) =>
    edits.patchStep(ai, at, ['apply_effect'], change);
  const effects = edits.effectChoices(draft).map(({ key, name }) => ({ value: key, label: name }));
  const fields = [
    textField(label(t, 'homebrew.itemForm.effectName'), step.name, (name) => patch({ name }), {
      wide: true,
    }),
    optionalChoice(
      label(t, 'homebrew.itemForm.effect'),
      step.effect,
      label(t, 'homebrew.itemForm.none'),
      effects,
      (effect) => patch({ effect })
    ),
    toggleField(
      label(t, 'homebrew.itemForm.concentration'),
      step.concentration === true,
      (concentration) => patch({ concentration })
    ),
    optionalText(label(t, 'homebrew.itemForm.note'), step.note, (note) => patch({ note }), {
      wide: true,
    }),
  ];
  if (!full) return fields;
  return [...fields, ...durationFields(context, step, at)];
}

function durationFields(context: Context, step: StepOf<'apply_effect'>, at: number): ItemField[] {
  const { ai, options, t } = context;
  const { duration } = step;
  const toggle = switched(t, 'homebrew.itemForm.hasDuration', duration !== undefined, (on) =>
    edits.toggleDuration(ai, at, on)
  );
  if (duration === undefined) return [toggle];
  const patch = (change: Partial<typeof duration>) => edits.patchDuration(ai, at, change);
  return [
    toggle,
    choiceField(
      label(t, 'homebrew.itemForm.durationKind'),
      duration.kind,
      codeOptions(DURATION_KINDS),
      (kind) => patch({ kind })
    ),
    optionalNumber(
      label(t, 'homebrew.itemForm.amount'),
      duration.amount,
      (amount) => patch({ amount }),
      { min: 1 }
    ),
    choiceField(
      label(t, 'homebrew.itemForm.expiresOn'),
      duration.expiresOn,
      codeOptions(DURATION_EXPIRY),
      (expiresOn) => patch({ expiresOn })
    ),
    optionalChoice(
      label(t, 'homebrew.itemForm.condition'),
      step.condition,
      label(t, 'homebrew.itemForm.none'),
      refOptions(options.conditions),
      (condition) => edits.patchStep(ai, at, ['apply_effect'], { condition })
    ),
  ];
}

function resourceFields(
  { ai, t }: Context,
  step: StepOf<'spend'> | StepOf<'regain'>,
  at: number
): ItemField[] {
  const patch = (change: { resource?: string; amount?: number }) =>
    edits.patchStep(ai, at, ['spend', 'regain'], change);
  return [
    textField(
      label(t, 'homebrew.itemForm.resource'),
      step.resource,
      (resource) => patch({ resource }),
      { wide: true }
    ),
    optionalNumber(
      label(t, 'homebrew.itemForm.amount'),
      step.amount,
      (amount) => patch({ amount }),
      { min: 0 }
    ),
  ];
}
