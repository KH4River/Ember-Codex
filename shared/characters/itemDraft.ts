import { EN } from '../i18n/en';
import { hasMessage } from '../i18n/messages';
import type {
  AbilityCode,
  PackAbilityDamage,
  PackAbilityModifier,
  PackActionOverride,
  PackArmour,
  PackConditionModifier,
  PackDamageModifierRef,
  PackDuration,
  PackEffect,
  PackEffectArmourClass,
  PackEffectSpeed,
  PackRecharge,
  PackRechargeLevelBonus,
  PackRollModifier,
  PackSense,
  PackWeapon,
  RollModifierKind,
} from '../models/ContentPack';
import { STEP_KINDS, type CustomItemInput } from '../models/CustomItem';
import type {
  PackAbilityAction,
  PackAbilityCost,
  PackAbilityStep,
  PackActionMitigation,
  PackActionReroll,
  PackActionSlotRestore,
  PackStepBonus,
} from '../models/Sheet';
import type { Translate } from '../packs/diagnostics';

/** One change to the item being written. An edit whose target is missing
 *  returns the draft as it was. */
export type ItemEdit = (draft: CustomItemInput) => CustomItemInput;

/** The lists an effect carries that the form adds rows to. */
export type EffectRows = {
  modifiers: PackAbilityModifier;
  rollModifiers: PackRollModifier;
  speeds: PackEffectSpeed;
  senses: PackSense;
  conditionModifiers: PackConditionModifier;
  damageModifiers: PackDamageModifierRef;
  actionOverrides: PackActionOverride;
};

type StepKind = PackAbilityStep['kind'];
type StepOfKind<K extends StepKind> = Extract<PackAbilityStep, { kind: K }>;
type Step = PackAbilityStep | undefined;
type RangeKey = 'range' | 'thrownRange';
type RangePart = 'normal' | 'long';

const newKey = (): string => crypto.randomUUID();

export function emptyItem(): CustomItemInput {
  return { name: '', weight: 0, costCp: 0, requiresAttunement: false };
}

function emptyWeapon(): PackWeapon {
  return { category: 'simple_melee', damageDice: '', damageType: '', properties: [] };
}

function emptyArmour(): PackArmour {
  return { armourType: 'light', baseAc: 10, stealthDisadvantage: false };
}

function emptyEffect(): PackEffect {
  return {
    key: newKey(),
    name: '',
    baseValue: 0,
    modifiers: [],
    rollModifiers: [],
    speeds: [],
    senses: [],
    conditionModifiers: [],
    damageModifiers: [],
    saveProficiencies: [],
    weaponProperties: [],
    languages: [],
    actionOverrides: [],
  };
}

function emptyAction(): PackAbilityAction {
  return { key: newKey(), name: '', activation: 'action', steps: [] };
}

const EMPTY_ROWS: { [List in keyof EffectRows]: () => EffectRows[List] } = {
  modifiers: () => ({ ability: 'STR', amount: 0, maxScore: 20 }),
  rollModifiers: () => ({ scope: '', kind: 'flat', amount: 1 }),
  speeds: () => ({ kind: 'fly', speedDelta: 0 }),
  senses: () => ({ kind: 'darkvision', rangeFeet: 30 }),
  conditionModifiers: () => ({ condition: '', relation: 'immune' }),
  damageModifiers: () => ({ damageType: '', relation: 'resistant' }),
  actionOverrides: () => ({ action: 'dash', activation: 'bonus_action' }),
};

/** A new step starts with the one field its kind cannot do without. */
const EMPTY_STEPS: { [Kind in StepKind]: () => StepOfKind<Kind> } = {
  attack: () => ({ kind: 'attack', ability: 'STR', proficiency: 'weapon', damage: [] }),
  damage: () => ({ kind: 'damage', dice: '', type: '' }),
  heal: () => ({ kind: 'heal', dice: '' }),
  save: () => ({ kind: 'save', ability: 'DEX' }),
  check: () => ({ kind: 'check', ability: 'DEX' }),
  apply_effect: () => ({ kind: 'apply_effect', name: '' }),
  spend: () => ({ kind: 'spend', resource: '', amount: 1 }),
  regain: () => ({ kind: 'regain', resource: '' }),
  note: () => ({ kind: 'note', text: '' }),
};

/** What is sent to the writer. */
export function itemInput(draft: CustomItemInput): CustomItemInput {
  return {
    ...draft,
    name: draft.name.trim(),
    description: draft.description?.trim() || undefined,
    weapon: draft.weapon && weaponInput(draft.weapon),
  };
}

/** A range with no normal distance yet is only half typed, and is not sent. */
function weaponInput(weapon: PackWeapon): PackWeapon {
  return {
    ...weapon,
    range: rangeSent(weapon, 'range'),
    thrownRange: rangeSent(weapon, 'thrownRange'),
  };
}

function rangeSent<Key extends RangeKey>(weapon: PackWeapon, key: Key): PackWeapon[Key] {
  if (rangePart(weapon, key, 'normal') === undefined) return undefined;
  return weapon[key];
}

// ---- row helpers ----

function patchAt<Row>(rows: Row[], at: number, change: (row: Row) => Row): Row[] {
  return rows.map((row, index) => (index === at ? change(row) : row));
}

function dropAt<Row>(rows: Row[], at: number): Row[] {
  return rows.filter((_row, index) => index !== at);
}

function editEffect(ei: number, change: (effect: PackEffect) => PackEffect): ItemEdit {
  return (draft) => {
    if (draft.effects?.[ei] === undefined) return draft;
    return { ...draft, effects: patchAt(draft.effects, ei, change) };
  };
}

function editAction(
  ai: number,
  change: (action: PackAbilityAction) => PackAbilityAction
): ItemEdit {
  return (draft) => {
    if (draft.actions?.[ai] === undefined) return draft;
    return { ...draft, actions: patchAt(draft.actions, ai, change) };
  };
}

function editStep(ai: number, at: number, change: (step: PackAbilityStep) => Step): ItemEdit {
  return (draft) => {
    const step = draft.actions?.[ai]?.steps?.[at];
    if (step === undefined) return draft;
    const next = change(step);
    if (next === undefined) return draft;
    return editAction(ai, (action) => ({
      ...action,
      steps: patchAt(action.steps ?? [], at, () => next),
    }))(draft);
  };
}

// ---- item ----

export function patchItem(patch: Partial<CustomItemInput>): ItemEdit {
  return (draft) => ({ ...draft, ...patch });
}

export function toggleWeapon(on: boolean): ItemEdit {
  if (on) return patchItem({ weapon: emptyWeapon() });
  return patchItem({ weapon: undefined });
}

export function patchWeapon(patch: Partial<PackWeapon>): ItemEdit {
  return (draft) => {
    if (draft.weapon === undefined) return draft;
    return { ...draft, weapon: { ...draft.weapon, ...patch } };
  };
}

function rangeOf(normal: number, long: number): PackWeapon['range'] {
  if (normal <= 0 && long <= 0) return undefined;
  if (long > 0) return { normal: Math.max(normal, 0), long };
  return { normal };
}

/** A range is a pair. Each end is kept as typed, whichever is typed first. */
export function patchRange(key: RangeKey, part: RangePart, value: number): ItemEdit {
  return (draft) => {
    if (draft.weapon === undefined) return draft;
    const ends = {
      normal: rangePart(draft.weapon, key, 'normal') ?? 0,
      long: rangePart(draft.weapon, key, 'long') ?? 0,
      [part]: value,
    };
    return patchWeapon({ [key]: rangeOf(ends.normal, ends.long) })(draft);
  };
}

export function toggleArmour(on: boolean): ItemEdit {
  if (on) return patchItem({ armour: emptyArmour() });
  return patchItem({ armour: undefined });
}

export function patchArmour(patch: Partial<PackArmour>): ItemEdit {
  return (draft) => {
    if (draft.armour === undefined) return draft;
    return { ...draft, armour: { ...draft.armour, ...patch } };
  };
}

// ---- damage modifiers ----

export function addDamageModifier(): ItemEdit {
  return (draft) => ({
    ...draft,
    damageModifiers: [...(draft.damageModifiers ?? []), EMPTY_ROWS.damageModifiers()],
  });
}

export function patchDamageModifier(at: number, patch: Partial<PackDamageModifierRef>): ItemEdit {
  return (draft) => ({
    ...draft,
    damageModifiers: patchAt(draft.damageModifiers ?? [], at, (row) => ({ ...row, ...patch })),
  });
}

export function removeDamageModifier(at: number): ItemEdit {
  return (draft) => ({ ...draft, damageModifiers: dropAt(draft.damageModifiers ?? [], at) });
}

// ---- effects ----

export function addEffect(): ItemEdit {
  return (draft) => ({ ...draft, effects: [...(draft.effects ?? []), emptyEffect()] });
}

export function patchEffect(ei: number, patch: Partial<PackEffect>): ItemEdit {
  return editEffect(ei, (effect) => ({ ...effect, ...patch }));
}

/** A step naming a removed effect would be refused, so it names none. */
function forgetEffect(key: string, action: PackAbilityAction): PackAbilityAction {
  const steps = action.steps?.map((step) => {
    if (step.kind !== 'apply_effect' || step.effect !== key) return step;
    return { ...step, effect: undefined };
  });
  return { ...action, steps };
}

export function removeEffect(ei: number): ItemEdit {
  return (draft) => {
    const removed = draft.effects?.[ei];
    if (removed === undefined) return draft;
    return {
      ...draft,
      effects: dropAt(draft.effects ?? [], ei),
      actions: draft.actions?.map((action) => forgetEffect(removed.key, action)),
    };
  };
}

function editEffectRows<List extends keyof EffectRows>(
  ei: number,
  list: List,
  change: (rows: EffectRows[List][]) => EffectRows[List][]
): ItemEdit {
  return editEffect(ei, (effect) => {
    const rows = (effect[list] ?? []) as EffectRows[List][];
    return { ...effect, [list]: change(rows) };
  });
}

export function addEffectRow(ei: number, list: keyof EffectRows): ItemEdit {
  return editEffectRows(ei, list, (rows) => [...rows, EMPTY_ROWS[list]()]);
}

export function patchEffectRow<List extends keyof EffectRows>(
  ei: number,
  list: List,
  at: number,
  patch: Partial<EffectRows[List]>
): ItemEdit {
  return editEffectRows(ei, list, (rows) => patchAt(rows, at, (row) => ({ ...row, ...patch })));
}

export function removeEffectRow(ei: number, list: keyof EffectRows, at: number): ItemEdit {
  return editEffectRows(ei, list, (rows) => dropAt(rows, at));
}

function editRoll(
  ei: number,
  at: number,
  change: (row: PackRollModifier) => PackRollModifier
): ItemEdit {
  return editEffectRows(ei, 'rollModifiers', (rows) => patchAt(rows, at, change));
}

/** The three basis kinds carry no flat amount, and the schema refuses one:
 *  picking the kind clears what the other kinds use. */
export function setRollKind(ei: number, at: number, kind: RollModifierKind): ItemEdit {
  const basisKind = kind === 'proficiency' || kind === 'ability' || kind === 'level';
  if (basisKind) return patchEffectRow(ei, 'rollModifiers', at, { kind, amount: 0 });
  return patchEffectRow(ei, 'rollModifiers', at, { kind });
}

/** The condition is a shape, not a flat value: `always` means the key is
 *  absent, and the other choices are objects. */
function conditionOf(kind: string): PackRollModifier['when'] {
  if (kind === 'ability_at_least') return { kind, ability: 'WIS', score: 13 };
  if (kind === 'proficient' || kind === 'not_proficient') return { kind };
  return undefined;
}

export function setRollCondition(ei: number, at: number, kind: string): ItemEdit {
  return patchEffectRow(ei, 'rollModifiers', at, { when: conditionOf(kind) });
}

export function patchConditionAbility(ei: number, at: number, ability: AbilityCode): ItemEdit {
  return editRoll(ei, at, (row) => {
    if (row.when?.kind !== 'ability_at_least') return row;
    return { ...row, when: { ...row.when, ability } };
  });
}

export function patchConditionScore(ei: number, at: number, score: number): ItemEdit {
  return editRoll(ei, at, (row) => {
    if (row.when?.kind !== 'ability_at_least') return row;
    return { ...row, when: { ...row.when, score } };
  });
}

/** A breakpoint carries the value that is filled in; the schema accepts a
 *  level with either an amount or dice, and validation says the rest. */
export function addRollLevel(ei: number, at: number): ItemEdit {
  return editRoll(ei, at, (row) => ({
    ...row,
    byLevel: [...(row.byLevel ?? []), { level: 1, amount: 0 }],
  }));
}

export function patchRollLevel(
  ei: number,
  at: number,
  li: number,
  patch: Partial<{ level: number; amount: number; dice: string }>
): ItemEdit {
  return editRoll(ei, at, (row) => ({
    ...row,
    byLevel: patchAt(row.byLevel ?? [], li, (entry) => ({ ...entry, ...patch })),
  }));
}

export function removeRollLevel(ei: number, at: number, li: number): ItemEdit {
  return editRoll(ei, at, (row) => ({ ...row, byLevel: dropAt(row.byLevel ?? [], li) }));
}

function editSpeed(
  ei: number,
  at: number,
  change: (row: PackEffectSpeed) => PackEffectSpeed
): ItemEdit {
  return editEffectRows(ei, 'speeds', (rows) => patchAt(rows, at, change));
}

/** The breakpoints a `walk` row carries. */
export function addSpeedLevel(ei: number, at: number): ItemEdit {
  return editSpeed(ei, at, (row) => ({
    ...row,
    byLevel: [...(row.byLevel ?? []), { level: 1, speedDelta: 0 }],
  }));
}

export function patchSpeedLevel(
  ei: number,
  at: number,
  li: number,
  patch: Partial<{ level: number; speedDelta: number }>
): ItemEdit {
  return editSpeed(ei, at, (row) => ({
    ...row,
    byLevel: patchAt(row.byLevel ?? [], li, (entry) => ({ ...entry, ...patch })),
  }));
}

export function removeSpeedLevel(ei: number, at: number, li: number): ItemEdit {
  return editSpeed(ei, at, (row) => ({ ...row, byLevel: dropAt(row.byLevel ?? [], li) }));
}

export function toggleRecharge(ei: number, on: boolean): ItemEdit {
  if (on) return patchEffect(ei, { recharge: { interval: 'long_rest', usesMax: 1 } });
  return patchEffect(ei, { recharge: undefined });
}

function editRecharge(ei: number, change: (recharge: PackRecharge) => PackRecharge): ItemEdit {
  return editEffect(ei, (effect) => {
    if (effect.recharge === undefined) return effect;
    return { ...effect, recharge: change(effect.recharge) };
  });
}

export function patchRecharge(ei: number, patch: Partial<PackRecharge>): ItemEdit {
  return editRecharge(ei, (recharge) => ({ ...recharge, ...patch }));
}

export function addRechargeLevel(ei: number): ItemEdit {
  return editRecharge(ei, (recharge) => ({
    ...recharge,
    levelBonuses: [...(recharge.levelBonuses ?? []), { classLevel: 1, usesBonus: 1 }],
  }));
}

export function patchRechargeLevel(
  ei: number,
  at: number,
  patch: Partial<PackRechargeLevelBonus>
): ItemEdit {
  return editRecharge(ei, (recharge) => ({
    ...recharge,
    levelBonuses: patchAt(recharge.levelBonuses ?? [], at, (entry) => ({ ...entry, ...patch })),
  }));
}

export function removeRechargeLevel(ei: number, at: number): ItemEdit {
  return editRecharge(ei, (recharge) => ({
    ...recharge,
    levelBonuses: dropAt(recharge.levelBonuses ?? [], at),
  }));
}

/** A crit range is one number or nothing. */
export function setCrit(ei: number, threshold: number | undefined): ItemEdit {
  if (threshold === undefined) return patchEffect(ei, { crit: undefined });
  return patchEffect(ei, { crit: { threshold } });
}

export function toggleArmourClass(ei: number, on: boolean): ItemEdit {
  if (on) return patchEffect(ei, { armourClass: { kind: 'bonus', base: 0 } });
  return patchEffect(ei, { armourClass: undefined });
}

export function patchArmourClass(ei: number, patch: Partial<PackEffectArmourClass>): ItemEdit {
  return editEffect(ei, (effect) => {
    if (effect.armourClass === undefined) return effect;
    return { ...effect, armourClass: { ...effect.armourClass, ...patch } };
  });
}

// ---- actions ----

export function addAction(): ItemEdit {
  return (draft) => ({ ...draft, actions: [...(draft.actions ?? []), emptyAction()] });
}

export function patchAction(ai: number, patch: Partial<PackAbilityAction>): ItemEdit {
  return editAction(ai, (action) => ({ ...action, ...patch }));
}

export function removeAction(ai: number): ItemEdit {
  return (draft) => ({ ...draft, actions: dropAt(draft.actions ?? [], ai) });
}

export function toggleMitigation(ai: number, on: boolean): ItemEdit {
  if (on) return patchAction(ai, { mitigation: { trigger: 'hit', operation: 'half' } });
  return patchAction(ai, { mitigation: undefined });
}

export function patchMitigation(ai: number, patch: Partial<PackActionMitigation>): ItemEdit {
  return editAction(ai, (action) => {
    if (action.mitigation === undefined) return action;
    return { ...action, mitigation: { ...action.mitigation, ...patch } };
  });
}

export function toggleReroll(ai: number, on: boolean): ItemEdit {
  if (on) {
    return patchAction(ai, {
      reroll: { trigger: 'save_failed', bonusKind: 'constant', amount: 1 },
    });
  }
  return patchAction(ai, { reroll: undefined });
}

export function patchReroll(ai: number, patch: Partial<PackActionReroll>): ItemEdit {
  return editAction(ai, (action) => {
    if (action.reroll === undefined) return action;
    return { ...action, reroll: { ...action.reroll, ...patch } };
  });
}

export function toggleSlotRestore(ai: number, on: boolean): ItemEdit {
  if (on) {
    return patchAction(ai, { slotRestore: { pool: 'spellcasting', budgetKind: 'half_level' } });
  }
  return patchAction(ai, { slotRestore: undefined });
}

export function patchSlotRestore(ai: number, patch: Partial<PackActionSlotRestore>): ItemEdit {
  return editAction(ai, (action) => {
    if (action.slotRestore === undefined) return action;
    return { ...action, slotRestore: { ...action.slotRestore, ...patch } };
  });
}

export function addCost(ai: number): ItemEdit {
  return editAction(ai, (action) => ({
    ...action,
    costs: [...(action.costs ?? []), { kind: 'use', amount: 1 }],
  }));
}

const EMPTY_COSTS: {
  [Kind in PackAbilityCost['kind']]: (amount: number) => Extract<PackAbilityCost, { kind: Kind }>;
} = {
  resource: (amount) => ({ kind: 'resource', resource: '', amount }),
  spell_slot: (amount) => ({ kind: 'spell_slot', level: 1, amount }),
  use: (amount) => ({ kind: 'use', amount }),
};

/** A new kind starts with its own field and drops the old kind's. */
function patchedCost(row: PackAbilityCost, patch: Partial<PackAbilityCost>): PackAbilityCost {
  if (patch.kind !== undefined && patch.kind !== row.kind) {
    return EMPTY_COSTS[patch.kind](row.amount ?? 1);
  }
  return { ...row, ...patch } as PackAbilityCost;
}

export function patchCost(ai: number, at: number, patch: Partial<PackAbilityCost>): ItemEdit {
  return editAction(ai, (action) => ({
    ...action,
    costs: patchAt(action.costs ?? [], at, (row) => patchedCost(row, patch)),
  }));
}

export function removeCost(ai: number, at: number): ItemEdit {
  return editAction(ai, (action) => ({ ...action, costs: dropAt(action.costs ?? [], at) }));
}

// ---- steps ----

export function addStep(ai: number, kind: StepKind): ItemEdit {
  return editAction(ai, (action) => ({
    ...action,
    steps: [...(action.steps ?? []), EMPTY_STEPS[kind]()],
  }));
}

export function removeStep(ai: number, at: number): ItemEdit {
  return editAction(ai, (action) => ({ ...action, steps: dropAt(action.steps ?? [], at) }));
}

/** Each kind has its own fields, so a patch names the kinds that have them.
 *  The kind is checked here because a template branch is not a runtime
 *  guarantee. */
export function patchStep<Kind extends StepKind>(
  ai: number,
  at: number,
  kinds: readonly Kind[],
  patch: Partial<StepOfKind<Kind>>
): ItemEdit {
  return editStep(ai, at, (step) => {
    if (!(kinds as readonly StepKind[]).includes(step.kind)) return undefined;
    return { ...step, ...patch } as PackAbilityStep;
  });
}

export function toggleStepBonus(ai: number, at: number, on: boolean): ItemEdit {
  return editStep(ai, at, (step) => {
    if (step.kind !== 'damage' && step.kind !== 'heal') return undefined;
    if (on) return { ...step, bonus: { kind: 'constant', amount: 1 } };
    return { ...step, bonus: undefined };
  });
}

export function patchStepBonus(ai: number, at: number, patch: Partial<PackStepBonus>): ItemEdit {
  return editStep(ai, at, (step) => {
    if (step.kind !== 'damage' && step.kind !== 'heal') return undefined;
    if (step.bonus === undefined) return undefined;
    return { ...step, bonus: { ...step.bonus, ...patch } };
  });
}

/** A window is a whole object or nothing, and only an `apply_effect` step
 *  carries one. */
export function toggleDuration(ai: number, at: number, on: boolean): ItemEdit {
  return editStep(ai, at, (step) => {
    if (step.kind !== 'apply_effect') return undefined;
    if (on) return { ...step, duration: { kind: 'rounds', amount: 1 } };
    return { ...step, duration: undefined };
  });
}

export function patchDuration(ai: number, at: number, patch: Partial<PackDuration>): ItemEdit {
  return editStep(ai, at, (step) => {
    if (step.kind !== 'apply_effect' || step.duration === undefined) return undefined;
    return { ...step, duration: { ...step.duration, ...patch } };
  });
}

function editAttackDamage(
  ai: number,
  at: number,
  change: (rows: PackAbilityDamage[]) => PackAbilityDamage[]
): ItemEdit {
  return editStep(ai, at, (step) => {
    if (step.kind !== 'attack') return undefined;
    return { ...step, damage: change(step.damage) };
  });
}

export function addAttackDamage(ai: number, at: number): ItemEdit {
  return editAttackDamage(ai, at, (rows) => [...rows, { dice: '', type: '' }]);
}

export function patchAttackDamage(
  ai: number,
  at: number,
  li: number,
  patch: Partial<PackAbilityDamage>
): ItemEdit {
  return editAttackDamage(ai, at, (rows) => patchAt(rows, li, (row) => ({ ...row, ...patch })));
}

export function removeAttackDamage(ai: number, at: number, li: number): ItemEdit {
  return editAttackDamage(ai, at, (rows) => dropAt(rows, li));
}

// ---- reads ----

/** A range reads as a bare number or a pair, whichever was filled in.
 *  Undefined is an empty box. */
export function rangePart(weapon: PackWeapon, key: RangeKey, part: RangePart): number | undefined {
  const range = weapon[key];
  if (range === undefined) return undefined;
  if (typeof range === 'number') {
    if (part === 'normal') return range;
    return undefined;
  }
  return range[part] || undefined;
}

export function effectChoices(draft: CustomItemInput): { key: string; name: string }[] {
  return (draft.effects ?? []).map((effect) => ({
    key: effect.key,
    name: effect.name || effect.key,
  }));
}

/** The steps a player writes without opening the full surface. */
const COMMON_STEPS: readonly StepKind[] = ['attack', 'damage', 'heal', 'note', 'apply_effect'];

export function stepKindsShown(full: boolean): StepKind[] {
  return STEP_KINDS.filter((kind) => full || COMMON_STEPS.includes(kind));
}

export function numberFrom(raw: string, fallback = 0): number {
  return optionalNumberFrom(raw) ?? fallback;
}

/** A blank optional number is absent, not zero. */
export function optionalNumberFrom(raw: string): number | undefined {
  if (raw.trim() === '') return undefined;
  // A phone keyboard may type a comma for the decimal mark.
  const value = Number(raw.replace(',', '.'));
  if (Number.isNaN(value)) return undefined;
  return value;
}

/** A code is a stored value, not a sentence: `two_handed` reads "Two Handed"
 *  until a catalogue key gives it a translated name. */
export function codeLabel(code: string): string {
  return code
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function damageTypeLabel(type: string, t: Translate): string {
  const key = `damage.${type}`;
  if (hasMessage(EN, key)) return t({ key });
  return codeLabel(type);
}
