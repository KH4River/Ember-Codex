import { Component, computed, inject, input, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';

import {
  ACTIVATIONS,
  AMOUNT_KINDS,
  ARMOUR_CLASS_KINDS,
  ATTACK_PROFICIENCIES,
  COST_KINDS,
  DAMAGE_RELATIONS,
  DURATION_EXPIRY,
  DURATION_KINDS,
  MITIGATION_OPERATIONS,
  MITIGATION_TRIGGERS,
  OVERRIDE_ACTIONS,
  OVERRIDE_ACTIVATIONS,
  RECHARGE_INTERVALS,
  REROLL_BONUS_KINDS,
  REST_TRIGGERS,
  REST_USES,
  ROLL_CONSTRAINTS,
  ROLL_KINDS,
  ROLL_LIMITS,
  SENSE_KINDS,
  SIZES,
  SLOT_BUDGET_KINDS,
  SLOT_POOLS,
  SPEED_KINDS,
  STEP_KINDS,
  type CustomItemInput,
  type ItemFormOptions,
} from '@/models/CustomItem';
import type {
  AbilityCode,
  ArmourType,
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
  Ref,
  RollModifierKind,
  WeaponProperty,
} from '@/models/ContentPack';
import type {
  PackAbilityAction,
  PackAbilityCost,
  PackAbilityStep,
  PackActionMitigation,
  PackActionReroll,
  PackActionSlotRestore,
  PackStepBonus,
} from '@/models/Sheet';
import { HomebrewService } from '@/homebrew/homebrew.service';
import { EN } from '@/i18n/en';
import { hasMessage } from '@/i18n/messages';
import { LocaleService } from '@/locale/locale.service';

/** What a host needs after a save: the ref to carry the item, and the input
 *  that made it, so the host can show the row before the next load. */
export interface CreatedItem {
  ref: Ref;
  input: CustomItemInput;
}

/** The item a player writes. The simple half is always on screen and `full`
 *  reveals the rest of the pack's item surface, because a magic item may carry
 *  an aura, a crit range or a reaction and the form has to be able to say so.
 *  The shape is the pack's, so the writer validates exactly what an import
 *  would. A host opens this in a dialog or renders it directly, so it never
 *  closes a window it did not open. */
@Component({
  selector: 'app-homebrew-item-form',
  imports: [MatButtonModule, MatFormFieldModule, MatSelectModule],
  templateUrl: './homebrew-item-form.html',
  styleUrl: './homebrew-item-form.scss',
})
export class HomebrewItemForm {
  /** A page passes the vocabulary as an input; a dialog passes it as data, so
   *  the same component serves both without knowing which one it is in. */
  options = input<ItemFormOptions>();
  saved = output<CreatedItem>();

  private readonly dialogData = inject<ItemFormOptions | null>(MAT_DIALOG_DATA, { optional: true });
  protected readonly formOptions = computed(() => this.options() ?? this.dialogData ?? NO_OPTIONS);

  private readonly dialogRef = inject(MatDialogRef<HomebrewItemForm>, { optional: true });
  private readonly homebrew = inject(HomebrewService);
  protected readonly locale = inject(LocaleService);
  /** A host that renders the form directly has no window to close. */
  protected readonly inDialog = this.dialogRef !== null;

  protected readonly full = signal(false);
  protected readonly draft = signal<CustomItemInput>(emptyItem());
  protected readonly problems = signal<string[]>([]);
  protected readonly saving = signal(false);
  protected readonly armourTypes: readonly ArmourType[] = ['light', 'medium', 'heavy', 'shield'];

  protected readonly activations = ACTIVATIONS;
  protected readonly amountKinds = AMOUNT_KINDS;
  protected readonly armourClassKinds = ARMOUR_CLASS_KINDS;
  protected readonly attackProficiencies = ATTACK_PROFICIENCIES;
  protected readonly costKinds = COST_KINDS;
  protected readonly damageRelations = DAMAGE_RELATIONS;
  protected readonly durationExpiry = DURATION_EXPIRY;
  protected readonly durationKinds = DURATION_KINDS;
  protected readonly mitigationOperations = MITIGATION_OPERATIONS;
  protected readonly mitigationTriggers = MITIGATION_TRIGGERS;
  protected readonly overrideActions = OVERRIDE_ACTIONS;
  protected readonly overrideActivations = OVERRIDE_ACTIVATIONS;
  protected readonly rechargeIntervals = RECHARGE_INTERVALS;
  protected readonly rerollBonuses = REROLL_BONUS_KINDS;
  protected readonly restTriggers = REST_TRIGGERS;
  protected readonly restUses = REST_USES;
  protected readonly rollConstraints = ROLL_CONSTRAINTS;
  protected readonly rollKinds = ROLL_KINDS;
  protected readonly rollLimits = ROLL_LIMITS;
  protected readonly senseKinds = SENSE_KINDS;
  protected readonly sizes = SIZES;
  protected readonly slotBudgetKinds = SLOT_BUDGET_KINDS;
  protected readonly slotPools = SLOT_POOLS;
  protected readonly speedKinds = SPEED_KINDS;
  protected readonly stepKinds = STEP_KINDS;

  protected effects(): PackEffect[] {
    return this.draft().effects ?? [];
  }

  protected actions(): PackAbilityAction[] {
    return this.draft().actions ?? [];
  }

  protected damageModifiers(): PackDamageModifierRef[] {
    return this.draft().damageModifiers ?? [];
  }

  protected effectChoices(): { key: string; name: string }[] {
    return this.effects().map((effect) => ({ key: effect.key, name: effect.name || effect.key }));
  }

  // ---- item ----

  protected patch(patch: Partial<CustomItemInput>): void {
    this.draft.update((current) => ({ ...current, ...patch }));
  }

  protected setWeapon(enabled: boolean): void {
    this.patch({ weapon: enabled ? emptyWeapon() : undefined });
  }

  protected patchWeapon(patch: Partial<PackWeapon>): void {
    const weapon = this.draft().weapon;
    if (weapon === undefined) return;
    this.patch({ weapon: { ...weapon, ...patch } });
  }

  /** A range is a pair; a blank second number is no long range. */
  protected patchRange(key: 'range' | 'thrownRange', normal: number, long: number): void {
    const weapon = this.draft().weapon;
    if (weapon === undefined) return;
    const range = normal <= 0 ? undefined : long > 0 ? { normal, long } : { normal };
    this.patch({ weapon: { ...weapon, [key]: range } });
  }

  protected setArmour(enabled: boolean): void {
    this.patch({ armour: enabled ? emptyArmour() : undefined });
  }

  protected patchArmour(patch: Partial<PackArmour>): void {
    const armour = this.draft().armour;
    if (armour === undefined) return;
    this.patch({ armour: { ...armour, ...patch } });
  }

  // ---- damage modifiers ----

  protected addDamageModifier(): void {
    this.patch({
      damageModifiers: [...this.damageModifiers(), { damageType: '', relation: 'resistant' }],
    });
  }

  protected patchDamageModifier(index: number, patch: Partial<PackDamageModifierRef>): void {
    this.patch({
      damageModifiers: this.damageModifiers().map((row, at) =>
        at === index ? { ...row, ...patch } : row,
      ),
    });
  }

  protected removeDamageModifier(index: number): void {
    this.patch({ damageModifiers: this.damageModifiers().filter((_row, at) => at !== index) });
  }

  // ---- effects ----

  protected addEffect(): void {
    this.patch({ effects: [...this.effects(), emptyEffect()] });
  }

  protected patchEffect(index: number, patch: Partial<PackEffect>): void {
    this.patch({
      effects: this.effects().map((row, at) => (at === index ? { ...row, ...patch } : row)),
    });
  }

  protected removeEffect(index: number): void {
    this.patch({ effects: this.effects().filter((_row, at) => at !== index) });
  }

  protected addAbilityModifier(index: number): void {
    this.patchEffect(index, {
      modifiers: [
        ...(this.effects()[index]?.modifiers ?? []),
        { ability: 'STR', amount: 0, maxScore: 20 },
      ],
    });
  }

  protected patchAbilityModifier(
    index: number,
    at: number,
    patch: Partial<PackAbilityModifier>,
  ): void {
    const rows = this.effects()[index]?.modifiers ?? [];
    this.patchEffect(index, {
      modifiers: rows.map((row, rowIndex) => (rowIndex === at ? { ...row, ...patch } : row)),
    });
  }

  protected removeAbilityModifier(index: number, at: number): void {
    const rows = this.effects()[index]?.modifiers ?? [];
    this.patchEffect(index, { modifiers: rows.filter((_row, rowIndex) => rowIndex !== at) });
  }

  protected addRollModifier(index: number): void {
    this.patchEffect(index, {
      rollModifiers: [
        ...(this.effects()[index]?.rollModifiers ?? []),
        { scope: '', kind: 'flat', amount: 1 },
      ],
    });
  }

  protected patchRollModifier(index: number, at: number, patch: Partial<PackRollModifier>): void {
    const rows = this.effects()[index]?.rollModifiers ?? [];
    this.patchEffect(index, {
      rollModifiers: rows.map((row, rowIndex) => (rowIndex === at ? { ...row, ...patch } : row)),
    });
  }

  /** The three basis kinds carry no flat amount, and the schema refuses one:
   *  picking the kind clears what the other kinds use. */
  protected patchRollKind(index: number, at: number, kind: RollModifierKind): void {
    const basisKind = kind === 'proficiency' || kind === 'ability' || kind === 'level';
    this.patchRollModifier(index, at, basisKind ? { kind, amount: 0 } : { kind });
  }

  protected removeRollModifier(index: number, at: number): void {
    const rows = this.effects()[index]?.rollModifiers ?? [];
    this.patchEffect(index, { rollModifiers: rows.filter((_row, rowIndex) => rowIndex !== at) });
  }

  /** A breakpoint carries the value that is filled in; the schema accepts a
   *  level with either an amount or dice, and validation says the rest. */
  protected addRollLevel(index: number, at: number): void {
    const row = this.effects()[index]?.rollModifiers?.[at];
    if (row === undefined) return;
    this.patchRollModifier(index, at, {
      byLevel: [...(row.byLevel ?? []), { level: 1, amount: 0 }],
    });
  }

  protected patchRollLevel(
    index: number,
    at: number,
    levelAt: number,
    patch: Partial<{ level: number; amount: number; dice: string }>,
  ): void {
    const row = this.effects()[index]?.rollModifiers?.[at];
    if (row === undefined) return;
    this.patchRollModifier(index, at, {
      byLevel: (row.byLevel ?? []).map((entry, entryIndex) =>
        entryIndex === levelAt ? { ...entry, ...patch } : entry,
      ),
    });
  }

  protected removeRollLevel(index: number, at: number, levelAt: number): void {
    const row = this.effects()[index]?.rollModifiers?.[at];
    if (row === undefined) return;
    this.patchRollModifier(index, at, {
      byLevel: (row.byLevel ?? []).filter((_entry, entryIndex) => entryIndex !== levelAt),
    });
  }

  protected setRecharge(index: number, enabled: boolean): void {
    this.patchEffect(index, {
      recharge: enabled ? { interval: 'long_rest', usesMax: 1 } : undefined,
    });
  }

  protected patchRecharge(index: number, patch: Partial<PackRecharge>): void {
    const recharge = this.effects()[index]?.recharge;
    if (recharge === undefined) return;
    this.patchEffect(index, { recharge: { ...recharge, ...patch } });
  }

  protected addRechargeLevel(index: number): void {
    const recharge = this.effects()[index]?.recharge;
    if (recharge === undefined) return;
    this.patchRecharge(index, {
      levelBonuses: [...(recharge.levelBonuses ?? []), { classLevel: 1, usesBonus: 1 }],
    });
  }

  protected patchRechargeLevel(
    index: number,
    at: number,
    patch: Partial<PackRechargeLevelBonus>,
  ): void {
    const recharge = this.effects()[index]?.recharge;
    if (recharge === undefined) return;
    this.patchRecharge(index, {
      levelBonuses: (recharge.levelBonuses ?? []).map((entry, entryIndex) =>
        entryIndex === at ? { ...entry, ...patch } : entry,
      ),
    });
  }

  protected removeRechargeLevel(index: number, at: number): void {
    const recharge = this.effects()[index]?.recharge;
    if (recharge === undefined) return;
    this.patchRecharge(index, {
      levelBonuses: (recharge.levelBonuses ?? []).filter((_entry, entryIndex) => entryIndex !== at),
    });
  }

  protected addSpeed(index: number): void {
    this.patchEffect(index, {
      speeds: [...(this.effects()[index]?.speeds ?? []), { kind: 'fly', speedDelta: 0 }],
    });
  }

  protected patchSpeed(index: number, at: number, patch: Partial<PackEffectSpeed>): void {
    const rows = this.effects()[index]?.speeds ?? [];
    this.patchEffect(index, {
      speeds: rows.map((row, rowIndex) => (rowIndex === at ? { ...row, ...patch } : row)),
    });
  }

  protected removeSpeed(index: number, at: number): void {
    const rows = this.effects()[index]?.speeds ?? [];
    this.patchEffect(index, { speeds: rows.filter((_row, rowIndex) => rowIndex !== at) });
  }

  /** The breakpoints a `walk` row carries (Barbarian Fast Movement's 10/15). */
  protected addSpeedLevel(index: number, at: number): void {
    const row = this.effects()[index]?.speeds?.[at];
    if (row === undefined) return;
    this.patchSpeed(index, at, {
      byLevel: [...(row.byLevel ?? []), { level: 1, speedDelta: 0 }],
    });
  }

  protected patchSpeedLevel(
    index: number,
    at: number,
    levelAt: number,
    patch: Partial<{ level: number; speedDelta: number }>,
  ): void {
    const row = this.effects()[index]?.speeds?.[at];
    if (row === undefined) return;
    this.patchSpeed(index, at, {
      byLevel: (row.byLevel ?? []).map((entry, entryIndex) =>
        entryIndex === levelAt ? { ...entry, ...patch } : entry,
      ),
    });
  }

  protected removeSpeedLevel(index: number, at: number, levelAt: number): void {
    const row = this.effects()[index]?.speeds?.[at];
    if (row === undefined) return;
    this.patchSpeed(index, at, {
      byLevel: (row.byLevel ?? []).filter((_entry, entryIndex) => entryIndex !== levelAt),
    });
  }

  protected addSense(index: number): void {
    this.patchEffect(index, {
      senses: [...(this.effects()[index]?.senses ?? []), { kind: 'darkvision', rangeFeet: 30 }],
    });
  }

  protected patchSense(index: number, at: number, patch: Partial<PackSense>): void {
    const rows = this.effects()[index]?.senses ?? [];
    this.patchEffect(index, {
      senses: rows.map((row, rowIndex) => (rowIndex === at ? { ...row, ...patch } : row)),
    });
  }

  protected removeSense(index: number, at: number): void {
    const rows = this.effects()[index]?.senses ?? [];
    this.patchEffect(index, { senses: rows.filter((_row, rowIndex) => rowIndex !== at) });
  }

  protected addConditionModifier(index: number): void {
    this.patchEffect(index, {
      conditionModifiers: [
        ...(this.effects()[index]?.conditionModifiers ?? []),
        { condition: '', relation: 'immune' },
      ],
    });
  }

  protected patchConditionModifier(
    index: number,
    at: number,
    patch: Partial<PackConditionModifier>,
  ): void {
    const rows = this.effects()[index]?.conditionModifiers ?? [];
    this.patchEffect(index, {
      conditionModifiers: rows.map((row, rowIndex) =>
        rowIndex === at ? { ...row, ...patch } : row,
      ),
    });
  }

  protected removeConditionModifier(index: number, at: number): void {
    const rows = this.effects()[index]?.conditionModifiers ?? [];
    this.patchEffect(index, {
      conditionModifiers: rows.filter((_row, rowIndex) => rowIndex !== at),
    });
  }

  protected addEffectDamageModifier(index: number): void {
    this.patchEffect(index, {
      damageModifiers: [
        ...(this.effects()[index]?.damageModifiers ?? []),
        { damageType: '', relation: 'resistant' },
      ],
    });
  }

  protected patchEffectDamageModifier(
    index: number,
    at: number,
    patch: Partial<PackDamageModifierRef>,
  ): void {
    const rows = this.effects()[index]?.damageModifiers ?? [];
    this.patchEffect(index, {
      damageModifiers: rows.map((row, rowIndex) =>
        rowIndex === at ? { ...row, ...patch } : row,
      ),
    });
  }

  protected removeEffectDamageModifier(index: number, at: number): void {
    const rows = this.effects()[index]?.damageModifiers ?? [];
    this.patchEffect(index, {
      damageModifiers: rows.filter((_row, rowIndex) => rowIndex !== at),
    });
  }

  protected addActionOverride(index: number): void {
    this.patchEffect(index, {
      actionOverrides: [
        ...(this.effects()[index]?.actionOverrides ?? []),
        { action: 'dash', activation: 'bonus_action' },
      ],
    });
  }

  protected patchActionOverride(index: number, at: number, patch: Partial<PackActionOverride>): void {
    const rows = this.effects()[index]?.actionOverrides ?? [];
    this.patchEffect(index, {
      actionOverrides: rows.map((row, rowIndex) => (rowIndex === at ? { ...row, ...patch } : row)),
    });
  }

  protected removeActionOverride(index: number, at: number): void {
    const rows = this.effects()[index]?.actionOverrides ?? [];
    this.patchEffect(index, {
      actionOverrides: rows.filter((_row, rowIndex) => rowIndex !== at),
    });
  }

  protected setArmourClass(index: number, enabled: boolean): void {
    this.patchEffect(index, {
      armourClass: enabled ? { kind: 'bonus', base: 0 } : undefined,
    });
  }

  protected patchArmourClass(index: number, patch: Partial<PackEffectArmourClass>): void {
    const armourClass = this.effects()[index]?.armourClass;
    if (armourClass === undefined) return;
    this.patchEffect(index, { armourClass: { ...armourClass, ...patch } });
  }

  protected toggleSaveProficiency(index: number, ability: AbilityCode, on: boolean): void {
    const rows = this.effects()[index]?.saveProficiencies ?? [];
    this.patchEffect(index, {
      saveProficiencies: on ? [...rows, ability] : rows.filter((entry) => entry !== ability),
    });
  }

  protected toggleEffectProperty(index: number, property: WeaponProperty, on: boolean): void {
    const rows = this.effects()[index]?.weaponProperties ?? [];
    this.patchEffect(index, {
      weaponProperties: on ? [...rows, property] : rows.filter((entry) => entry !== property),
    });
  }

  protected toggleEffectLanguage(index: number, ref: Ref, on: boolean): void {
    const rows = this.effects()[index]?.languages ?? [];
    this.patchEffect(index, {
      languages: on ? [...rows, ref] : rows.filter((entry) => entry !== ref),
    });
  }

  // ---- actions ----

  protected addAction(): void {
    this.patch({ actions: [...this.actions(), emptyAction()] });
  }

  protected patchAction(index: number, patch: Partial<PackAbilityAction>): void {
    this.patch({
      actions: this.actions().map((row, at) => (at === index ? { ...row, ...patch } : row)),
    });
  }

  protected removeAction(index: number): void {
    this.patch({ actions: this.actions().filter((_row, at) => at !== index) });
  }

  protected setMitigation(index: number, enabled: boolean): void {
    this.patchAction(index, {
      mitigation: enabled ? { trigger: 'hit', operation: 'half' } : undefined,
    });
  }

  protected patchMitigation(index: number, patch: Partial<PackActionMitigation>): void {
    const mitigation = this.actions()[index]?.mitigation;
    if (mitigation === undefined) return;
    this.patchAction(index, { mitigation: { ...mitigation, ...patch } });
  }

  protected setReroll(index: number, enabled: boolean): void {
    this.patchAction(index, {
      reroll: enabled ? { trigger: 'save_failed', bonusKind: 'constant', amount: 1 } : undefined,
    });
  }

  protected patchReroll(index: number, patch: Partial<PackActionReroll>): void {
    const reroll = this.actions()[index]?.reroll;
    if (reroll === undefined) return;
    this.patchAction(index, { reroll: { ...reroll, ...patch } });
  }

  protected setSlotRestore(index: number, enabled: boolean): void {
    this.patchAction(index, {
      slotRestore: enabled ? { pool: 'spellcasting', budgetKind: 'half_level' } : undefined,
    });
  }

  protected patchSlotRestore(index: number, patch: Partial<PackActionSlotRestore>): void {
    const restore = this.actions()[index]?.slotRestore;
    if (restore === undefined) return;
    this.patchAction(index, { slotRestore: { ...restore, ...patch } });
  }

  protected addCost(index: number): void {
    this.patchAction(index, {
      costs: [...(this.actions()[index]?.costs ?? []), { kind: 'use', amount: 1 }],
    });
  }

  protected patchCost(index: number, at: number, patch: Partial<PackAbilityCost>): void {
    const rows = this.actions()[index]?.costs ?? [];
    this.patchAction(index, {
      costs: rows.map((row, rowIndex) =>
        rowIndex === at ? ({ ...row, ...patch } as PackAbilityCost) : row,
      ),
    });
  }

  protected removeCost(index: number, at: number): void {
    const rows = this.actions()[index]?.costs ?? [];
    this.patchAction(index, { costs: rows.filter((_row, rowIndex) => rowIndex !== at) });
  }

  protected addStep(index: number, kind: PackAbilityStep['kind']): void {
    this.patchAction(index, {
      steps: [...(this.actions()[index]?.steps ?? []), emptyStep(kind)],
    });
  }

  protected removeStep(index: number, at: number): void {
    const rows = this.actions()[index]?.steps ?? [];
    this.patchAction(index, { steps: rows.filter((_row, rowIndex) => rowIndex !== at) });
  }

  /** Each kind has its own fields, so each gets its own patch: a single loose
   *  patch would let a heal step carry a damage type. The kind is checked
   *  again here because a template branch is not a runtime guarantee. */
  protected patchAttack(index: number, at: number, patch: Partial<AttackStep>): void {
    const step = this.step(index, at);
    if (step?.kind !== 'attack') return;
    this.replaceStep(index, at, { ...step, ...patch });
  }

  /** Damage and heal share dice, a label and a bonus, so they share a patch. */
  protected patchDiceStep(index: number, at: number, patch: Partial<DicePatch>): void {
    const step = this.step(index, at);
    if (step?.kind !== 'damage' && step?.kind !== 'heal') return;
    this.replaceStep(index, at, { ...step, ...patch });
  }

  protected patchDamageType(index: number, at: number, type: string): void {
    const step = this.step(index, at);
    if (step?.kind !== 'damage') return;
    this.replaceStep(index, at, { ...step, type });
  }

  /** A save and a check both roll against an ability and a DC. */
  protected patchAbilityStep(index: number, at: number, patch: Partial<AbilityPatch>): void {
    const step = this.step(index, at);
    if (step?.kind !== 'save' && step?.kind !== 'check') return;
    this.replaceStep(index, at, { ...step, ...patch });
  }

  protected patchSave(index: number, at: number, patch: Partial<SaveStep>): void {
    const step = this.step(index, at);
    if (step?.kind !== 'save') return;
    this.replaceStep(index, at, { ...step, ...patch });
  }

  protected patchCheck(index: number, at: number, patch: Partial<CheckStep>): void {
    const step = this.step(index, at);
    if (step?.kind !== 'check') return;
    this.replaceStep(index, at, { ...step, ...patch });
  }

  protected patchApplyEffect(
    index: number,
    at: number,
    patch: Partial<ApplyEffectStep>,
  ): void {
    const step = this.step(index, at);
    if (step?.kind !== 'apply_effect') return;
    this.replaceStep(index, at, { ...step, ...patch });
  }

  /** Spend and regain differ only in which way the pool moves. */
  protected patchResourceStep(index: number, at: number, patch: Partial<ResourcePatch>): void {
    const step = this.step(index, at);
    if (step?.kind !== 'spend' && step?.kind !== 'regain') return;
    this.replaceStep(index, at, { ...step, ...patch });
  }

  protected patchNote(index: number, at: number, text: string): void {
    const step = this.step(index, at);
    if (step?.kind !== 'note') return;
    this.replaceStep(index, at, { ...step, text });
  }

  /** A window is a whole object or nothing, and only an `apply_effect` step
   *  carries one, so it is replaced rather than patched through the union. */
  protected setDuration(index: number, at: number, enabled: boolean): void {
    const step = this.actions()[index]?.steps?.[at];
    if (step === undefined || step.kind !== 'apply_effect') return;
    this.replaceStep(index, at, {
      ...step,
      duration: enabled ? { kind: 'rounds', amount: 1 } : undefined,
    });
  }

  protected patchDuration(index: number, at: number, patch: Partial<PackDuration>): void {
    const step = this.actions()[index]?.steps?.[at];
    if (step?.kind !== 'apply_effect' || step.duration === undefined) return;
    this.replaceStep(index, at, { ...step, duration: { ...step.duration, ...patch } });
  }

  private replaceStep(index: number, at: number, step: PackAbilityStep): void {
    const rows = this.actions()[index]?.steps ?? [];
    this.patchAction(index, {
      steps: rows.map((row, rowIndex) => (rowIndex === at ? step : row)),
    });
  }

  protected addAttackDamage(index: number, at: number): void {
    const step = this.actions()[index]?.steps?.[at];
    if (step?.kind !== 'attack') return;
    this.replaceStep(index, at, { ...step, damage: [...step.damage, { dice: '', type: '' }] });
  }

  protected patchAttackDamage(
    index: number,
    at: number,
    damageAt: number,
    patch: Partial<PackAbilityDamage>,
  ): void {
    const step = this.actions()[index]?.steps?.[at];
    if (step?.kind !== 'attack') return;
    this.replaceStep(index, at, {
      ...step,
      damage: step.damage.map((row, rowIndex) =>
        rowIndex === damageAt ? { ...row, ...patch } : row,
      ),
    });
  }

  protected removeAttackDamage(index: number, at: number, damageAt: number): void {
    const step = this.actions()[index]?.steps?.[at];
    if (step?.kind !== 'attack') return;
    this.replaceStep(index, at, {
      ...step,
      damage: step.damage.filter((_row, rowIndex) => rowIndex !== damageAt),
    });
  }

  /** The condition of a roll modifier is a shape, not a flat value: `always`
   *  means the key is absent, and the other two are objects. */
  protected patchWhen(index: number, at: number, kind: string): void {
    if (kind === 'ability_at_least') {
      this.patchRollModifier(index, at, { when: { kind, ability: 'WIS', score: 13 } });
      return;
    }
    if (kind === 'proficient' || kind === 'not_proficient') {
      this.patchRollModifier(index, at, { when: { kind } });
      return;
    }
    this.patchRollModifier(index, at, { when: undefined });
  }

  protected patchWhenAbility(index: number, at: number, ability: AbilityCode): void {
    const when = this.effects()[index]?.rollModifiers?.[at]?.when;
    if (when?.kind !== 'ability_at_least') return;
    this.patchRollModifier(index, at, { when: { ...when, ability } });
  }

  protected patchWhenScore(index: number, at: number, score: number): void {
    const when = this.effects()[index]?.rollModifiers?.[at]?.when;
    if (when?.kind !== 'ability_at_least') return;
    this.patchRollModifier(index, at, { when: { ...when, score } });
  }

  /** A crit range is one number or nothing. */
  protected patchCrit(index: number, event: Event): void {
    const threshold = this.optionalNumberOf(event);
    this.patchEffect(index, {
      crit: threshold === undefined ? undefined : { threshold },
    });
  }

  /** A weapon's thrown range reads as a bare number or a pair, whichever the
   *  player filled in. */
  protected thrownNormal(weapon: PackWeapon): number {
    if (weapon.thrownRange === undefined) return 0;
    if (typeof weapon.thrownRange === 'number') return weapon.thrownRange;
    return weapon.thrownRange.normal;
  }

  protected thrownLong(weapon: PackWeapon): number {
    if (weapon.thrownRange === undefined) return 0;
    if (typeof weapon.thrownRange === 'number') return 0;
    return weapon.thrownRange.long ?? 0;
  }

  /** The five steps a player writes without opening the full surface. */
  protected isCommonStep(kind: PackAbilityStep['kind']): boolean {
    return ['attack', 'damage', 'heal', 'note', 'apply_effect'].includes(kind);
  }

  /** A damage or heal step's own bonus is a whole object, like a duration. */
  protected setStepBonus(index: number, at: number, enabled: boolean): void {
    const step = this.step(index, at);
    if (step?.kind !== 'damage' && step?.kind !== 'heal') return;
    this.replaceStep(index, at, {
      ...step,
      bonus: enabled ? { kind: 'constant', amount: 1 } : undefined,
    });
  }

  protected patchStepBonus(
    index: number,
    at: number,
    patch: Partial<PackStepBonus>,
  ): void {
    const step = this.step(index, at);
    if ((step?.kind !== 'damage' && step?.kind !== 'heal') || step.bonus === undefined) return;
    this.replaceStep(index, at, { ...step, bonus: { ...step.bonus, ...patch } });
  }

  private step(index: number, at: number): PackAbilityStep | undefined {
    return this.actions()[index]?.steps?.[at];
  }

  // ---- save ----

  protected async save(): Promise<void> {
    this.problems.set([]);
    this.saving.set(true);
    const input = this.input();
    try {
      const result = await this.homebrew.create(input);
      if (!result.ok) {
        this.problems.set(result.problems);
        return;
      }
      const created: CreatedItem = { ref: result.ref, input };
      this.saved.emit(created);
      if (this.dialogRef !== null) {
        this.dialogRef.close(created);
        return;
      }
      // The page keeps the form on screen, so it starts again empty.
      this.reset();
    } catch (error) {
      this.problems.set([error instanceof Error ? error.message : String(error)]);
    } finally {
      this.saving.set(false);
    }
  }

  protected cancel(): void {
    this.dialogRef?.close(null);
  }

  private reset(): void {
    this.draft.set(emptyItem());
    this.full.set(false);
  }

  private input(): CustomItemInput {
    const draft = this.draft();
    return {
      ...draft,
      name: draft.name.trim(),
      description: draft.description?.trim() || undefined,
    };
  }

  // ---- template helpers ----

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected checkedOf(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  protected numberOf(event: Event, fallback = 0): number {
    const raw = this.valueOf(event).trim();
    if (raw === '') return fallback;
    const value = Number(raw);
    return Number.isNaN(value) ? fallback : value;
  }

  /** A blank optional number is absent, not zero. */
  protected optionalNumberOf(event: Event): number | undefined {
    const raw = this.valueOf(event).trim();
    if (raw === '') return undefined;
    const value = Number(raw);
    return Number.isNaN(value) ? undefined : value;
  }

  /** A code is a stored value, not a sentence: `two_handed` reads "Two Handed"
   *  until a catalogue key gives it a translated name. Damage types have one. */
  protected codeLabel(code: string): string {
    return code
      .split('_')
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');
  }

  protected damageLabel(type: string): string {
    const key = `damage.${type}`;
    if (hasMessage(EN, key)) return this.locale.t({ key });
    return this.codeLabel(type);
  }
}

/** A form opened without a vocabulary is a wiring mistake, not a user state:
 *  the empty set keeps the screen standing while it is fixed. */
const NO_OPTIONS: ItemFormOptions = {
  abilities: [],
  categories: [],
  damageTypes: [],
  masteries: [],
  properties: [],
  rollScopes: [],
  conditions: [],
  languages: [],
  classes: [],
  ammunition: [],
};

const newKey = (): string => crypto.randomUUID();

/** The step members that share a patch, named once so the template's calls are
 *  checked against the field each kind actually has. */
type AttackStep = Extract<PackAbilityStep, { kind: 'attack' }>;
type SaveStep = Extract<PackAbilityStep, { kind: 'save' }>;
type CheckStep = Extract<PackAbilityStep, { kind: 'check' }>;
type ApplyEffectStep = Extract<PackAbilityStep, { kind: 'apply_effect' }>;
type DicePatch = Pick<Extract<PackAbilityStep, { kind: 'damage' }>, 'dice' | 'label' | 'bonus'>;
type AbilityPatch = Pick<SaveStep, 'ability' | 'dc' | 'label'>;
type ResourcePatch = Pick<Extract<PackAbilityStep, { kind: 'spend' }>, 'resource' | 'amount'>;

function emptyItem(): CustomItemInput {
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

/** A new step starts with the one field its kind cannot do without. */
function emptyStep(kind: PackAbilityStep['kind']): PackAbilityStep {
  switch (kind) {
    case 'attack':
      return { kind, ability: 'STR', proficiency: 'weapon', damage: [] };
    case 'damage':
      return { kind, dice: '', type: '' };
    case 'heal':
      return { kind, dice: '' };
    case 'save':
      return { kind, ability: 'DEX' };
    case 'check':
      return { kind, ability: 'DEX' };
    case 'apply_effect':
      return { kind, name: '' };
    case 'spend':
      return { kind, resource: '', amount: 1 };
    case 'regain':
      return { kind, resource: '' };
    case 'note':
      return { kind, text: '' };
  }
}
