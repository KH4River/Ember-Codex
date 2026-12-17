import { Component, computed, DestroyRef, inject, input, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';

import * as itemDraft from '@/characters/itemDraft';
import type { ItemEdit } from '@/characters/itemDraft';
import { createItemForm } from '@/characters/itemForm';
import {
  ACTIVATIONS,
  AMOUNT_KINDS,
  ARMOUR_CLASS_KINDS,
  ARMOUR_TYPES,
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
  type CreatedItem,
  type ItemFormOptions,
} from '@/models/CustomItem';
import type { PackDamageModifierRef, PackEffect } from '@/models/ContentPack';
import type { PackAbilityAction } from '@/models/Sheet';
import { HomebrewService } from '@/homebrew/homebrew.service';
import { LocaleService } from '@/locale/locale.service';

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

  private readonly form = createItemForm({ create: (input) => this.homebrew.create(input) });
  private readonly state = signal(this.form.state());
  /** Public so a page can show the item beside the form as it is written. */
  readonly draft = computed(() => this.state().draft);
  protected readonly full = computed(() => this.state().full);
  protected readonly problems = computed(() => this.state().problems);
  protected readonly saving = computed(() => this.state().saving);

  protected readonly edits = itemDraft;
  protected readonly armourTypes = ARMOUR_TYPES;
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

  constructor() {
    const leave = this.form.subscribe(() => this.state.set(this.form.state()));
    inject(DestroyRef).onDestroy(leave);
  }

  protected effects(): PackEffect[] {
    return this.draft().effects ?? [];
  }

  protected actions(): PackAbilityAction[] {
    return this.draft().actions ?? [];
  }

  protected damageModifiers(): PackDamageModifierRef[] {
    return this.draft().damageModifiers ?? [];
  }

  protected edit(change: ItemEdit): void {
    this.form.update(change);
  }

  protected setFull(full: boolean): void {
    this.form.setFull(full);
  }

  protected async save(): Promise<void> {
    const created = await this.form.save();
    if (created === null) return;
    this.saved.emit(created);
    if (this.dialogRef !== null) {
      this.dialogRef.close(created);
      return;
    }
    // The page keeps the form on screen, so it starts again empty.
    this.form.reset();
  }

  protected cancel(): void {
    this.dialogRef?.close(null);
  }

  // ---- template helpers ----

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected checkedOf(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  protected damageLabel(type: string): string {
    return itemDraft.damageTypeLabel(type, (message) => this.locale.t(message));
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
