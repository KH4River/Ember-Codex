import type { DatabasePort } from '../DatabasePort';
import type {
  AbilityCode,
  DamageRelation,
  PackAbilityDamage,
  PackAbilityModifier,
  PackDamageModifierRef,
  PackDuration,
  PackEffect,
  PackEffectSpeed,
  PackRecharge,
  PackRollModifier,
  SenseKind,
} from '../../models/ContentPack';
import type {
  PackAbilityAction,
  PackAbilityCost,
  PackAbilityStep,
  PackStepBonus,
} from '../../models/Sheet';
import { resolveReference } from '../../packs/references';

/**
 * The rows an authored item hangs off it: resistances, passive effects and the
 * actions the sheet offers. The importer writes the same tables from a pack
 * file and this module mirrors it field for field, so an item the form builds
 * and the same item in a pack file produce the same rows. A caller owns the
 * transaction.
 */

// ---- Items: damage modifiers ----

/** `damage_modifier` has no owner column: the pair is a row of its own, linked
 *  to the item through the join table. Two items with the same resistance share
 *  it, which is why the row is looked up before it is written. */
export async function insertDamageModifier(
  port: DatabasePort,
  itemId: number,
  modifier: PackDamageModifierRef,
): Promise<void> {
  const damageTypeId = await codeId(port, 'damage_type', modifier.damageType);
  const existing = await port.get<{ id: number }>(
    'SELECT id FROM damage_modifier WHERE damage_type_id = ? AND relation = ?',
    [damageTypeId, modifier.relation],
  );
  let id = existing?.id;
  if (id === undefined) {
    await port.run(
      `INSERT INTO damage_modifier (id, damage_type_id, relation)
       VALUES ((SELECT COALESCE(MAX(id), 0) + 1 FROM damage_modifier), ?, ?)`,
      [damageTypeId, modifier.relation],
    );
    id = (await port.get<{ id: number }>('SELECT MAX(id) AS id FROM damage_modifier'))!.id;
  }
  await port.run(
    `INSERT INTO item_damage_modifier (item_id, damage_modifier_id, conditions_note)
     VALUES (?, ?, ?)`,
    [itemId, id, modifier.conditionsNote ?? null],
  );
}

// ---- Effects ----

/** Writes the effect and everything it contributes, and links it to the item.
 *  The id is returned so an action can name it. `slug` is the author's effect
 *  key, which is what an `apply_effect` step names. */
export async function insertEffect(
  port: DatabasePort,
  sourceId: number,
  slug: string,
  itemId: number,
  effect: PackEffect,
): Promise<number> {
  await port.run(
    `INSERT INTO effect (source_id, slug, name, description, base_value)
     VALUES (?, ?, ?, ?, ?)`,
    [sourceId, slug, effect.name, effect.description ?? null, effect.baseValue],
  );
  const row = await port.get<{ id: number }>(
    'SELECT id FROM effect WHERE source_id = ? AND slug = ?',
    [sourceId, slug],
  );
  if (row === undefined) throw new Error(`effect "${slug}" vanished after insert`);
  const effectId = row.id;

  await port.run('INSERT INTO item_effect (item_id, effect_id) VALUES (?, ?)', [
    itemId,
    effectId,
  ]);
  await insertAbilityModifiers(port, effectId, effect.modifiers ?? []);
  await insertRollModifiers(port, effectId, effect.rollModifiers ?? []);
  await insertRecharge(port, effectId, effect.recharge);
  await insertSpeeds(port, effectId, effect.speed, effect.speeds ?? []);
  await insertSenses(port, effectId, effect.darkvision, effect.senses ?? []);
  await insertCrit(port, effectId, effect.crit);
  await insertSize(port, effectId, effect.size);
  await insertEffectProperties(port, effectId, effect.weaponProperties ?? []);
  await insertEffectLanguages(port, effectId, effect.languages ?? []);
  await insertConditionModifiers(port, effectId, effect.conditionModifiers ?? []);
  await insertEffectDamageModifiers(port, effectId, effect.damageModifiers ?? []);
  await insertSaveProficiencies(port, effectId, effect.saveProficiencies ?? []);
  await insertActionEconomy(port, effectId, effect);
  await insertArmourClass(port, effectId, effect.armourClass);
  return effectId;
}

async function insertAbilityModifiers(
  port: DatabasePort,
  effectId: number,
  modifiers: readonly PackAbilityModifier[],
): Promise<void> {
  for (const modifier of modifiers) {
    await port.run(
      `INSERT INTO effect_modifier
         (effect_id, ability_id, amount, max_score, max_delta, sets_to_personal_max)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        effectId,
        await codeId(port, 'ability', modifier.ability),
        modifier.amount,
        modifier.maxScore ?? 20,
        modifier.maxDelta ?? null,
        bool(modifier.setsToPersonalMax ?? false),
      ],
    );
  }
}

async function insertRollModifiers(
  port: DatabasePort,
  effectId: number,
  modifiers: readonly PackRollModifier[],
): Promise<void> {
  for (const modifier of modifiers) {
    const when = modifier.when;
    const modifierId = await nextId(port, 'effect_roll_modifier');
    await port.run(
      `INSERT INTO effect_roll_modifier
         (id, effect_id, scope_id, kind, amount, dice, damage_type_id, trigger_text,
          ability_id, basis_id, multiplier_num, multiplier_den, when_kind,
          when_ability_id, when_min, limit_kind, weapon_range)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        modifierId,
        effectId,
        await codeId(port, 'roll_scope', modifier.scope),
        modifier.kind,
        modifier.amount ?? 0,
        modifier.dice ?? null,
        modifier.damageType === undefined
          ? null
          : await codeId(port, 'damage_type', modifier.damageType),
        modifier.triggerText ?? null,
        modifier.ability === undefined
          ? null
          : await codeId(port, 'ability', modifier.ability),
        modifier.basis === undefined ? null : await codeId(port, 'ability', modifier.basis),
        modifier.multiplier?.numerator ?? 1,
        modifier.multiplier?.denominator ?? 1,
        when?.kind ?? 'always',
        when !== undefined && when.kind === 'ability_at_least'
          ? await codeId(port, 'ability', when.ability)
          : null,
        when !== undefined && when.kind === 'ability_at_least' ? when.score : null,
        modifier.limit ?? 'none',
        modifier.weaponRange ?? null,
      ],
    );
    for (const row of modifier.byLevel ?? []) {
      await port.run(
        `INSERT INTO effect_roll_modifier_by_level (modifier_id, owner_level, amount, dice)
         VALUES (?, ?, ?, ?)`,
        [modifierId, row.level, row.amount ?? null, row.dice ?? null],
      );
    }
  }
}

async function insertRecharge(
  port: DatabasePort,
  effectId: number,
  recharge: PackRecharge | undefined,
): Promise<void> {
  if (recharge === undefined) return;
  await port.run(
    `INSERT INTO effect_recharge (effect_id, interval, uses_max, short_rest_returns)
     VALUES (?, ?, ?, ?)`,
    [effectId, recharge.interval, recharge.usesMax, recharge.shortRestReturns ?? null],
  );
  for (const bonus of recharge.levelBonuses ?? []) {
    await port.run(
      `INSERT INTO effect_recharge_level_bonus (effect_id, class_level, uses_bonus)
       VALUES (?, ?, ?)`,
      [effectId, bonus.classLevel, bonus.usesBonus],
    );
  }
}

/** One row per movement mode. `speed` is the older single walk row, and the
 *  breakpoints belong to walk alone. */
async function insertSpeeds(
  port: DatabasePort,
  effectId: number,
  speed: PackEffectSpeed | undefined,
  speeds: readonly PackEffectSpeed[],
): Promise<void> {
  const rows = new Map<string, PackEffectSpeed>();
  if (speed !== undefined) rows.set(speed.kind ?? 'walk', speed);
  for (const row of speeds) rows.set(row.kind ?? 'walk', row);
  for (const [kind, row] of rows) {
    await port.run(
      `INSERT INTO effect_speed (effect_id, kind, speed_delta, multiplier, fixed_speed)
       VALUES (?, ?, ?, ?, ?)`,
      [effectId, kind, row.speedDelta, row.multiplier ?? 1, row.fixed ?? null],
    );
  }
  for (const row of rows.get('walk')?.byLevel ?? []) {
    await port.run(
      `INSERT INTO effect_speed_by_level (effect_id, owner_level, speed_delta)
       VALUES (?, ?, ?)`,
      [effectId, row.level, row.speedDelta],
    );
  }
}

/** A sense is one row per kind. `darkvision` is the older single-sense row. */
async function insertSenses(
  port: DatabasePort,
  effectId: number,
  darkvision: { rangeFeet: number } | undefined,
  senses: readonly { kind: SenseKind; rangeFeet: number }[],
): Promise<void> {
  const ranges = new Map<SenseKind, number>();
  if (darkvision !== undefined) ranges.set('darkvision', darkvision.rangeFeet);
  for (const sense of senses) ranges.set(sense.kind, sense.rangeFeet);
  for (const [kind, rangeFeet] of ranges) {
    await port.run('INSERT INTO effect_sense (effect_id, kind, range_feet) VALUES (?, ?, ?)', [
      effectId,
      kind,
      rangeFeet,
    ]);
  }
}

async function insertCrit(
  port: DatabasePort,
  effectId: number,
  crit: { threshold: number } | undefined,
): Promise<void> {
  if (crit === undefined) return;
  await port.run('INSERT INTO effect_crit (effect_id, threshold) VALUES (?, ?)', [
    effectId,
    crit.threshold,
  ]);
}

async function insertSize(
  port: DatabasePort,
  effectId: number,
  size: string | undefined,
): Promise<void> {
  if (size === undefined) return;
  await port.run('INSERT INTO effect_size (effect_id, size) VALUES (?, ?)', [effectId, size]);
}

async function insertEffectProperties(
  port: DatabasePort,
  effectId: number,
  properties: readonly string[],
): Promise<void> {
  for (const property of properties) {
    await port.run(
      `INSERT INTO effect_weapon_property (effect_id, property_id)
       VALUES (?, (SELECT id FROM weapon_property WHERE code = ?))`,
      [effectId, property],
    );
  }
}

async function insertEffectLanguages(
  port: DatabasePort,
  effectId: number,
  languages: readonly string[],
): Promise<void> {
  for (const language of languages) {
    await port.run('INSERT INTO effect_language (effect_id, language_id) VALUES (?, ?)', [
      effectId,
      await referenceId(port, 'language', language),
    ]);
  }
}

async function insertConditionModifiers(
  port: DatabasePort,
  effectId: number,
  modifiers: readonly { condition: string; relation: DamageRelation }[],
): Promise<void> {
  for (const modifier of modifiers) {
    await port.run(
      `INSERT INTO effect_condition_modifier (effect_id, condition_id, relation)
       VALUES (?, ?, ?)`,
      [effectId, await referenceId(port, 'condition', modifier.condition), modifier.relation],
    );
  }
}

async function insertEffectDamageModifiers(
  port: DatabasePort,
  effectId: number,
  modifiers: readonly { damageType: string; relation: DamageRelation }[],
): Promise<void> {
  for (const modifier of modifiers) {
    await port.run(
      `INSERT INTO effect_damage_modifier (effect_id, damage_type_id, relation)
       VALUES (?, ?, ?)`,
      [
        effectId,
        await codeId(port, 'damage_type', modifier.damageType),
        modifier.relation,
      ],
    );
  }
}

async function insertSaveProficiencies(
  port: DatabasePort,
  effectId: number,
  abilities: readonly AbilityCode[],
): Promise<void> {
  for (const ability of abilities) {
    await port.run(
      'INSERT INTO effect_save_proficiency (effect_id, ability_id) VALUES (?, ?)',
      [effectId, await codeId(port, 'ability', ability)],
    );
  }
}

/** A standard action the effect moves, and the extra action its window grants
 *  (Cunning Action, Action Surge). */
async function insertActionEconomy(
  port: DatabasePort,
  effectId: number,
  effect: PackEffect,
): Promise<void> {
  for (const override of effect.actionOverrides ?? []) {
    await port.run(
      `INSERT INTO effect_action_override (effect_id, action, activation)
       VALUES (?, ?, ?)`,
      [effectId, override.action, override.activation],
    );
  }
  if (effect.extraActions !== undefined) {
    await port.run('INSERT INTO effect_extra_action (effect_id, amount) VALUES (?, ?)', [
      effectId,
      effect.extraActions,
    ]);
  }
}

/** A formula replaces the unarmored base; a bonus adds to the final AC. The
 *  defaults match the importer's: a formula assumes no armour unless told
 *  otherwise, a bonus assumes nothing. */
async function insertArmourClass(
  port: DatabasePort,
  effectId: number,
  armourClass: PackEffect['armourClass'],
): Promise<void> {
  if (armourClass === undefined) return;
  await port.run(
    `INSERT INTO effect_armour_class
       (effect_id, kind, base_ac, requires_no_armour, requires_no_shield,
        requires_no_heavy_armour, requires_armour)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      effectId,
      armourClass.kind,
      armourClass.base,
      bool(armourClass.requiresNoArmour ?? armourClass.kind === 'formula'),
      bool(armourClass.requiresNoShield ?? false),
      bool(armourClass.requiresNoHeavyArmour ?? false),
      bool(armourClass.requiresArmour ?? false),
    ],
  );
  for (const ability of armourClass.abilities ?? []) {
    await port.run(
      'INSERT INTO effect_armour_class_ability (effect_id, ability_id) VALUES (?, ?)',
      [effectId, await codeId(port, 'ability', ability)],
    );
  }
}

// ---- Actions ----

/** Writes the action, its costs and its steps. An `apply_effect` step resolves
 *  through the ids of the effects this same save wrote, never through a stored
 *  ref, because the effect row is written first. */
export async function insertAction(
  port: DatabasePort,
  sourceId: number,
  slug: string,
  itemId: number,
  action: PackAbilityAction,
  effectIds: ReadonlyMap<string, number>,
): Promise<void> {
  await port.run(
    `INSERT INTO ability_action
       (source_id, slug, name, item_id, activation, note, trigger, once_per)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      sourceId,
      slug,
      action.name,
      itemId,
      action.activation,
      action.note ?? null,
      action.trigger ?? null,
      action.oncePer ?? null,
    ],
  );
  const row = await port.get<{ id: number }>(
    'SELECT id FROM ability_action WHERE source_id = ? AND slug = ?',
    [sourceId, slug],
  );
  if (row === undefined) throw new Error(`action "${slug}" vanished after insert`);
  const actionId = row.id;

  await insertSlotRestore(port, actionId, action);
  await insertMitigation(port, actionId, action);
  await insertReroll(port, actionId, action);
  await insertCosts(port, actionId, action.costs ?? []);
  for (const [index, step] of (action.steps ?? []).entries()) {
    await insertStep(port, sourceId, actionId, index + 1, step, effectIds, `${slug}-${index + 1}`);
  }
}

async function insertSlotRestore(
  port: DatabasePort,
  actionId: number,
  action: PackAbilityAction,
): Promise<void> {
  const restore = action.slotRestore;
  if (restore === undefined) return;
  await port.run(
    `INSERT INTO ability_action_slot_restore
       (action_id, pool, budget_kind, budget_class_id, budget_rounding, max_slot_level)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      actionId,
      restore.pool,
      restore.budgetKind,
      restore.class === undefined ? null : await referenceId(port, 'class', restore.class),
      restore.rounding ?? 'down',
      restore.maxSlotLevel ?? null,
    ],
  );
}

async function insertMitigation(
  port: DatabasePort,
  actionId: number,
  action: PackAbilityAction,
): Promise<void> {
  const mitigation = action.mitigation;
  if (mitigation === undefined) return;
  await port.run(
    `INSERT INTO ability_action_mitigation
       (action_id, trigger, operation, dice, ability_id, class_id, multiplier)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      actionId,
      mitigation.trigger,
      mitigation.operation,
      mitigation.dice ?? null,
      mitigation.ability === undefined
        ? null
        : await codeId(port, 'ability', mitigation.ability),
      mitigation.class === undefined ? null : await referenceId(port, 'class', mitigation.class),
      mitigation.multiplier ?? 1,
    ],
  );
}

async function insertReroll(
  port: DatabasePort,
  actionId: number,
  action: PackAbilityAction,
): Promise<void> {
  const reroll = action.reroll;
  if (reroll === undefined) return;
  await port.run(
    `INSERT INTO ability_action_reroll
       (action_id, trigger, bonus_kind, amount, ability_id, class_id)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      actionId,
      reroll.trigger,
      reroll.bonusKind,
      reroll.amount ?? null,
      reroll.ability === undefined ? null : await codeId(port, 'ability', reroll.ability),
      reroll.class === undefined ? null : await referenceId(port, 'class', reroll.class),
    ],
  );
}

async function insertCosts(
  port: DatabasePort,
  actionId: number,
  costs: readonly PackAbilityCost[],
): Promise<void> {
  for (const [index, cost] of costs.entries()) {
    await port.run(
      `INSERT INTO ability_action_cost (action_id, cost_no, kind, resource_id, slot_level, amount)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        actionId,
        index + 1,
        cost.kind,
        cost.kind === 'resource' ? await referenceId(port, 'resource', cost.resource) : null,
        cost.kind === 'spell_slot' ? cost.level : null,
        cost.kind === 'resource' ? cost.amount : cost.amount ?? 1,
      ],
    );
  }
}

async function insertStep(
  port: DatabasePort,
  sourceId: number,
  actionId: number,
  stepNo: number,
  step: PackAbilityStep,
  effectIds: ReadonlyMap<string, number>,
  durationKey: string,
): Promise<void> {
  const stepId = await nextId(port, 'ability_action_step');
  await port.run(
    `INSERT INTO ability_action_step
       (id, action_id, step_no, kind, ability_id, proficient, bonus, label, dc,
        dc_ability_id, skill_id, duration_id, condition_id, concentration, effect_id,
        resource_id, amount, amount_kind, amount_ability_id, amount_class_id, note, text)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      stepId,
      actionId,
      stepNo,
      step.kind,
      'ability' in step ? await codeId(port, 'ability', step.ability) : null,
      step.kind === 'attack' && attackProficient(step) ? 1 : 0,
      step.kind === 'attack' ? step.bonus ?? 0 : 0,
      'label' in step ? step.label ?? null : null,
      step.kind === 'save' || step.kind === 'check' ? step.dc ?? null : null,
      step.kind === 'save' && step.dcAbility !== undefined
        ? await codeId(port, 'ability', step.dcAbility)
        : null,
      step.kind === 'check' && step.skill !== undefined
        ? await referenceId(port, 'skill', step.skill)
        : null,
      step.kind === 'apply_effect' && step.duration !== undefined
        ? await insertDuration(port, sourceId, durationKey, step.duration)
        : null,
      step.kind === 'apply_effect' && step.condition !== undefined
        ? await referenceId(port, 'condition', step.condition)
        : null,
      step.kind === 'apply_effect' && step.concentration === true ? 1 : 0,
      step.kind === 'apply_effect' && step.effect !== undefined
        ? effectIds.get(step.effect) ?? null
        : null,
      step.kind === 'spend' || step.kind === 'regain'
        ? await referenceId(port, 'resource', step.resource)
        : null,
      step.kind === 'spend' || step.kind === 'regain' ? step.amount ?? null : null,
      step.kind === 'regain' ? step.amountKind ?? null : null,
      step.kind === 'regain' && step.amountAbility !== undefined
        ? await codeId(port, 'ability', step.amountAbility)
        : null,
      step.kind === 'regain' && step.amountClass !== undefined
        ? await referenceId(port, 'class', step.amountClass)
        : null,
      step.kind === 'apply_effect' ? step.note ?? null : null,
      stepText(step),
    ],
  );

  if (step.kind === 'attack') {
    for (const [index, damage] of step.damage.entries()) {
      await insertStepDamage(port, stepId, index + 1, damage);
    }
  }
  if (step.kind === 'damage' && step.type !== undefined) {
    await insertStepDamage(port, stepId, 1, { dice: step.dice, type: step.type });
  }
  if ((step.kind === 'heal' || step.kind === 'damage') && step.bonus !== undefined) {
    await insertStepBonus(port, stepId, step.bonus);
  }
}

function stepText(step: PackAbilityStep): string | null {
  if (step.kind === 'note') return step.text;
  if (step.kind === 'damage' || step.kind === 'heal') return step.dice;
  return null;
}

/** `proficiency` supersedes the older boolean, and the sheet reads the boolean;
 *  the mapping is the importer's, so a pack and an authored item agree. */
function attackProficient(step: Extract<PackAbilityStep, { kind: 'attack' }>): boolean {
  if (step.proficiency !== undefined) return step.proficiency !== 'none';
  return step.proficient === true;
}

async function insertStepDamage(
  port: DatabasePort,
  stepId: number,
  damageNo: number,
  damage: PackAbilityDamage,
): Promise<void> {
  await port.run(
    `INSERT INTO ability_action_step_damage (step_id, damage_no, dice, damage_type_id)
     VALUES (?, ?, ?, ?)`,
    [stepId, damageNo, damage.dice, await codeId(port, 'damage_type', damage.type)],
  );
}

async function insertStepBonus(
  port: DatabasePort,
  stepId: number,
  bonus: PackStepBonus,
): Promise<void> {
  await port.run(
    `INSERT INTO ability_action_step_bonus (step_id, kind, amount, ability_id, class_id)
     VALUES (?, ?, ?, ?, ?)`,
    [
      stepId,
      bonus.kind,
      bonus.amount ?? null,
      bonus.ability === undefined ? null : await codeId(port, 'ability', bonus.ability),
      bonus.class === undefined ? null : await referenceId(port, 'class', bonus.class),
    ],
  );
}

/** A step's window, written as its own row so `End turn` can tick it. The key
 *  is the action and the step, which is unique inside this save. */
async function insertDuration(
  port: DatabasePort,
  sourceId: number,
  slug: string,
  duration: PackDuration,
): Promise<number> {
  const id = await nextId(port, 'duration');
  await port.run(
    `INSERT INTO duration
       (id, source_id, slug, name, kind, amount, expires_on, concentration)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      sourceId,
      slug,
      slug,
      duration.kind,
      duration.amount ?? null,
      duration.expiresOn ?? 'turn_end',
      duration.concentration === true ? 1 : 0,
    ],
  );
  for (const row of duration.amountByLevel ?? []) {
    await port.run(
      'INSERT INTO duration_amount_by_level (duration_id, owner_level, amount) VALUES (?, ?, ?)',
      [id, row.level, row.amount],
    );
  }
  return id;
}

// ---- Shared lookups ----

/** A closed-vocabulary row's id. A code that is not seeded means the database
 *  is incomplete, so the constraint error would be the same; failing here names
 *  the value instead. */
async function codeId(port: DatabasePort, table: ClosedLookup, value: string): Promise<number> {
  const column = table === 'damage_type' ? 'slug' : 'code';
  const row = await port.get<{ id: number }>(
    `SELECT id FROM "${table}" WHERE ${column} = ?`,
    [value],
  );
  if (row === undefined) {
    throw new Error(`no ${table} "${value}" is installed`);
  }
  return row.id;
}

type ClosedLookup = 'ability' | 'damage_type' | 'roll_scope' | 'weapon_property';

async function referenceId(
  port: DatabasePort,
  table: 'class' | 'skill' | 'condition' | 'language' | 'resource',
  ref: string,
): Promise<number> {
  const resolution = await resolveReference(port, table, ref, null);
  if (!resolution.found) {
    throw new Error(`no ${table} "${ref}" is installed`);
  }
  return resolution.id;
}

async function nextId(
  port: DatabasePort,
  table: 'effect_roll_modifier' | 'ability_action_step' | 'duration',
): Promise<number> {
  const row = await port.get<{ id: number }>(
    `SELECT COALESCE(MAX(id), 0) + 1 AS id FROM "${table}"`,
  );
  return row?.id ?? 1;
}

function bool(value: boolean): number {
  if (value) return 1;
  return 0;
}
