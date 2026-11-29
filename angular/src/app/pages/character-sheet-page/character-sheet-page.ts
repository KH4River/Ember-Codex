import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';

import { CharactersService } from '@/characters/characters.service';
import {
  abilityModifier,
  concentrationSaveDc,
  durationToRounds,
  nextRound,
  nextTurn,
  rollD20,
  rollDice,
  resourceTotal,
  tickEffects,
} from '@/characters/combat';
import { deriveSheet, effectiveAbilityScore } from '@/characters/derive';
import type {
  ActionDetail,
  ActionStep,
  ActiveEffect,
  ResourceRecoveryEvent,
  SheetData,
} from '@/models/Sheet';
import type { CharacterRollLogEntry } from '@/models/Character';
import type { AbilityCode } from '@/models/ContentPack';

/** The local sheet. It rolls what the content declares and tracks the state a
 *  player would otherwise keep on paper; it never decides whether an attack
 *  hits or whether a reaction is legal. */
@Component({
  selector: 'app-character-sheet-page',
  imports: [MatButtonModule, RouterLink],
  templateUrl: './character-sheet-page.html',
  styleUrl: './character-sheet-page.scss',
})
export class CharacterSheetPage implements OnInit {
  private readonly characters = inject(CharactersService);
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  readonly uuid = input.required<string>();
  readonly sheet = signal<SheetData | null>(null);
  readonly problems = signal<string[]>([]);
  readonly notice = signal<string | null>(null);
  readonly damageAmount = signal(0);
  readonly deathSavePips = [1, 2, 3];
  /** An action whose effect would replace a live concentration waits here for
   *  the player's answer instead of replacing it silently. */
  readonly pendingReplace = signal<{ action: ActionDetail; step: ActionStep } | null>(null);

  readonly character = computed(() => this.sheet()?.character ?? null);

  readonly totalLevel = computed(() =>
    (this.character()?.classes ?? []).reduce((sum, entry) => sum + entry.level, 0),
  );

  readonly classLine = computed(() => {
    const classes = this.sheet()?.classes ?? [];
    if (classes.length === 0) return null;
    return classes.map((entry) => `${entry.name} ${entry.level}`).join(' / ');
  });

  readonly hpPercent = computed(() => {
    const hp = this.character()?.hp;
    if (hp === undefined || hp.max <= 0) return 0;
    return Math.max(0, Math.min(100, Math.round((hp.current / hp.max) * 100)));
  });

  readonly recentLog = computed(() => [...(this.sheet()?.rollLog ?? [])].reverse());

  readonly derived = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return null;
    return deriveSheet(sheet);
  });

  readonly passivePerception = computed(
    () =>
      this.derived()?.passives.find(
        (passive) => passive.name.toLowerCase() === 'perception',
      ) ?? null,
  );

  readonly abilityGroups = computed(() => {
    const character = this.character();
    const computed = this.derived();
    if (character === null || computed === null) return [];
    return computed.saves.map((save) => {
      const score = effectiveAbilityScore(character, save.ability);
      return {
        ability: save.ability,
        name: ABILITY_NAMES[save.ability],
        score,
        modifier: abilityModifier(score),
        save: save.modifier,
        proficient: save.proficient,
        skills: computed.skills.filter((skill) => skill.ability === save.ability),
      };
    });
  });

  signed(value: number): string {
    if (value > 0) return `+${value}`;
    return `${value}`;
  }

  refName(ref: string): string {
    return shortRef(ref);
  }

  roundsText(rounds: number): string {
    if (rounds === 1) return '1 round';
    return `${rounds} rounds`;
  }

  recoveryText(resource: SheetData['resources'][number]): string {
    if (resource.recovery.length === 0) return 'Manual reset';
    return resource.recovery
      .map((recovery) => {
        const label = RECOVERY_LABELS[recovery.event];
        if (recovery.amount === undefined) return `${label}: all`;
        return `${label}: ${recovery.amount}`;
      })
      .join(' · ');
  }

  isManualMax(resource: SheetData['resources'][number]): boolean {
    return (
      resource.maxOverride === null &&
      resource.terms.some((term) => term.kind === 'manual')
    );
  }

  isOverMax(resource: SheetData['resources'][number]): boolean {
    const max = this.resourceMax(resource);
    if (max === null) return false;
    return resource.spent > max;
  }

  effectTiming(effect: ActiveEffect): string {
    if (effect.remaining === null) return DURATION_LABELS[effect.durationKind];
    return `${this.roundsText(effect.remaining)} · ends at ${EXPIRY_LABELS[effect.expiresOn]}`;
  }

  conditionTiming(condition: SheetData['conditions'][number]): string {
    if (condition.remainingRounds === null) return 'No duration';
    return `${this.roundsText(condition.remainingRounds)} left`;
  }

  activationLabel(action: ActionDetail): string {
    return ACTIVATION_LABELS[action.activation];
  }

  stepLabel(step: ActionStep): string {
    if (step.kind === 'spend') return this.resourceStepLabel('Spend', step);
    if (step.kind === 'regain') return this.resourceStepLabel('Regain', step);
    return STEP_LABELS[step.kind](step);
  }

  slotLabel(slot: { pool: 'spellcasting' | 'pact'; level: number }): string {
    if (slot.pool === 'pact') return 'pact magic';
    return `level ${slot.level}`;
  }

  logTime(entry: CharacterRollLogEntry): string {
    const date = new Date(entry.createdAt);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  private resourceStepLabel(verb: 'Spend' | 'Regain', step: ActionStep): string {
    const name = this.resourceName(step.resource);
    let amount = '';
    if (step.amount !== null) amount = `${step.amount} `;
    if (name === null) return `${verb} ${amount}`.trim();
    return `${verb} ${amount}${name}`;
  }

  private resourceName(ref: string | null): string | null {
    if (ref === null) return null;
    const resource = this.sheet()?.resources.find((entry) => entry.ref === ref);
    if (resource !== undefined) return resource.name;
    return shortRef(ref);
  }

  constructor() {}

  ngOnInit(): void {
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      const sheet = await this.characters.loadSheet(this.uuid());
      if (sheet === null) {
        this.problems.set([`no character with uuid "${this.uuid()}" is stored`]);
        return;
      }
      this.sheet.set(sheet);
    } catch (error) {
      this.problems.set([messageOf(error)]);
    }
  }

  // ---- uses and slots ----

  readonly slotRows = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return [];
    return sheet.spellSlotMax.map((slot) => {
      const spent =
        sheet.spellSlots.find(
          (entry) => entry.pool === slot.pool && entry.slotLevel === slot.level,
        )?.spent ?? 0;
      return { pool: slot.pool, level: slot.level, max: slot.max, spent };
    });
  });

  useMax(use: SheetData['uses'][number]): number {
    const detail = this.sheet()?.useDetails.find((entry) => entry.ref === use.effect);
    return detail?.max ?? 0;
  }

  useName(use: SheetData['uses'][number]): string {
    const detail = this.sheet()?.useDetails.find((entry) => entry.ref === use.effect);
    return detail?.name ?? use.effect;
  }

  spendUse(use: SheetData['uses'][number], amount: number): void {
    this.update((sheet) => {
      const rows = sheet.uses.map((entry) =>
        entry.effect === use.effect
          ? { ...entry, usesSpent: Math.max(0, entry.usesSpent + amount) }
          : entry,
      );
      return { ...sheet, uses: rows };
    });
  }

  spendSlot(row: { pool: 'spellcasting' | 'pact'; level: number }, amount: number): void {
    this.update((sheet) => {
      const rows = sheet.spellSlots.map((entry) => entry);
      const existing = rows.find(
        (entry) => entry.pool === row.pool && entry.slotLevel === row.level,
      );
      if (existing === undefined) {
        rows.push({
          pool: row.pool,
          slotLevel: row.level,
          spent: Math.max(0, amount),
          shortRestGeneration: 0,
          longRestGeneration: 0,
        });
        return { ...sheet, spellSlots: rows };
      }
      return {
        ...sheet,
        spellSlots: rows.map((entry) =>
          entry.pool === row.pool && entry.slotLevel === row.level
            ? { ...entry, spent: Math.max(0, entry.spent + amount) }
            : entry,
        ),
      };
    });
  }

  // ---- overrides ----

  setAcOverride(value: string): void {
    this.updateRules({ armourClassOverride: optionalNumber(value) });
  }

  setSpeedOverride(value: string): void {
    this.updateRules({ speedOverride: optionalNumber(value) });
  }

  private updateRules(change: Partial<SheetData['character']['rules']>): void {
    this.update((sheet) => ({
      ...sheet,
      character: {
        ...sheet.character,
        rules: { ...sheet.character.rules, ...change },
      },
    }));
  }

  // ---- resources ----
  resourceMax(resource: SheetData['resources'][number]): number | null {
    if (resource.maxOverride !== null) return resource.maxOverride;
    const character = this.character();
    if (character === null) return null;
    const characterLevel = character.classes.reduce(
      (sum, entry) => sum + entry.level,
      0,
    );
    return resourceTotal(resource, {
      characterLevel,
      classLevel: (classRef) =>
        character.classes.find((entry) => entry.class === classRef)?.level ?? 0,
      abilityModifier: (ability) =>
        abilityModifier(effectiveAbilityScore(character, ability)),
      proficiencyBonus: 2 + Math.floor((characterLevel - 1) / 4),
    });
  }

  resourceRemaining(resource: SheetData['resources'][number]): string {
    const max = this.resourceMax(resource);
    if (max === null) return `${resource.spent} spent`;
    return `${max - resource.spent}/${max}`;
  }

  spend(resource: SheetData['resources'][number], amount: number): void {
    this.update((sheet) => ({
      ...sheet,
      resources: sheet.resources.map((entry) =>
        entry.ref === resource.ref
          ? { ...entry, spent: Math.max(0, entry.spent + amount) }
          : entry,
      ),
    }));
  }

  regain(resource: SheetData['resources'][number], amount: number): void {
    this.spend(resource, -amount);
  }

  setResourceMax(resource: SheetData['resources'][number], value: string): void {
    const maxOverride = optionalNumber(value);
    this.update((sheet) => ({
      ...sheet,
      resources: sheet.resources.map((entry) =>
        entry.ref === resource.ref ? { ...entry, maxOverride } : entry,
      ),
    }));
  }

  // ---- turn and rest ----

  endTurn(): void {
    this.update((sheet) => {
      const ticked = tickEffects(sheet.activeEffects, 'turn_end');
      const endedConcentration = this.endsConcentration(ticked.expired, sheet);
      return {
        ...sheet,
        activeEffects: ticked.remaining,
        concentration: endedConcentration ? null : sheet.concentration,
        combat: nextTurn(sheet.combat),
        rollLog: this.appendLogs(
          sheet.rollLog,
          ticked.expired.map((effect) => logEntry(`Ended: ${effect.name}`, 'other')),
        ),
      };
    });
  }

  startTurn(): void {
    this.update((sheet) => {
      const ticked = tickEffects(sheet.activeEffects, 'turn_start');
      const endedConcentration = this.endsConcentration(ticked.expired, sheet);
      return {
        ...sheet,
        activeEffects: ticked.remaining,
        concentration: endedConcentration ? null : sheet.concentration,
        rollLog: this.appendLogs(
          sheet.rollLog,
          ticked.expired.map((effect) => logEntry(`Ended: ${effect.name}`, 'other')),
        ),
      };
    });
  }

  newRound(): void {
    this.update((sheet) => ({ ...sheet, combat: nextRound(sheet.combat) }));
  }

  private endsConcentration(
    expired: { concentration: boolean; name: string }[],
    sheet: SheetData,
  ): boolean {
    if (sheet.concentration === null) return false;
    return expired.some(
      (effect) => effect.concentration && effect.name === sheet.concentration?.name,
    );
  }

  shortRest(): void {
    this.update((sheet) => ({
      ...sheet,
      character: {
        ...sheet.character,
        rests: {
          ...sheet.character.rests,
          short: sheet.character.rests.short + 1,
        },
      },
      resources: sheet.resources.map((resource) => ({
        ...resource,
        spent: recovered(resource, 'short_rest'),
        shortRestGeneration: resource.shortRestGeneration + 1,
      })),
      uses: sheet.uses.map((use) => ({
        ...use,
        shortRestGeneration: use.shortRestGeneration + 1,
      })),
      spellSlots: sheet.spellSlots.map((slot) =>
        slot.pool === 'pact'
          ? { ...slot, spent: 0, shortRestGeneration: slot.shortRestGeneration + 1 }
          : slot,
      ),
    }));
  }

  longRest(): void {
    this.update((sheet) => ({
      ...sheet,
      character: {
        ...sheet.character,
        rests: {
          ...sheet.character.rests,
          long: sheet.character.rests.long + 1,
        },
        hp: {
          ...sheet.character.hp,
          current: sheet.character.hp.max,
          temp: 0,
        },
      },
      resources: sheet.resources.map((resource) => ({
        ...resource,
        spent: recovered(resource, 'long_rest'),
        longRestGeneration: resource.longRestGeneration + 1,
      })),
      uses: sheet.uses.map((use) => ({
        ...use,
        usesSpent: 0,
        longRestGeneration: use.longRestGeneration + 1,
      })),
      spellSlots: sheet.spellSlots.map((slot) => ({
        ...slot,
        spent: 0,
        longRestGeneration: slot.longRestGeneration + 1,
      })),
      concentration: null,
      activeEffects: withoutConcentration(
        sheet.activeEffects.filter(
          (effect) =>
            effect.durationKind !== 'until_rest' && effect.durationKind !== 'rounds',
        ),
        sheet.concentration,
      ),
      rollLog: this.appendLogs(sheet.rollLog, [logEntry('Long rest', 'other')]),
    }));
  }

  // ---- concentration ----

  endConcentration(): void {
    this.update((sheet) => ({
      ...sheet,
      concentration: null,
      activeEffects: withoutConcentration(sheet.activeEffects, sheet.concentration),
      rollLog: this.appendLogs(
        sheet.rollLog,
        sheet.concentration === null
          ? []
          : [logEntry(`Ended concentration: ${sheet.concentration.name}`, 'other')],
      ),
    }));
  }

  // ---- hit points ----

  setDamage(value: string): void {
    const amount = Number(value);
    if (Number.isFinite(amount) && amount >= 0) this.damageAmount.set(Math.floor(amount));
  }

  takeDamage(): void {
    const amount = this.damageAmount();
    if (amount <= 0) return;
    this.update((sheet) => this.applyDamage(sheet, amount));
  }

  heal(): void {
    const amount = this.damageAmount();
    if (amount <= 0) return;
    this.update((sheet) => ({
      ...sheet,
      character: {
        ...sheet.character,
        hp: {
          ...sheet.character.hp,
          current: Math.min(
            sheet.character.hp.max,
            sheet.character.hp.current + amount,
          ),
        },
      },
    }));
  }

  private applyDamage(sheet: SheetData, amount: number): SheetData {
    const hp = sheet.character.hp;
    const temp = Math.max(0, hp.temp - amount);
    const overflow = Math.max(0, amount - hp.temp);
    const current = Math.max(0, hp.current - overflow);
    const character = sheet.character;
    let concentration = sheet.concentration;
    let activeEffects = sheet.activeEffects;
    const logs: CharacterRollLogEntry[] = [logEntry(`Damage: ${amount}`, 'other')];

    if (concentration !== null) {
      const dc = concentrationSaveDc(amount);
      const ability: AbilityCode = 'CON';
      const save = rollD20(this.saveModifier(character, ability));
      logs.push({
        ...logEntry(`Concentration save (DC ${dc})`, 'save'),
        formula: 'd20',
        total: save.total,
        detail: `CON ${save.total >= dc ? 'success' : 'failure'}`,
      });
      if (save.total < dc) {
        logs.push(logEntry(`Concentration broken: ${concentration.name}`, 'other'));
        activeEffects = withoutConcentration(activeEffects, concentration);
        concentration = null;
      }
    }

    return {
      ...sheet,
      character: { ...character, hp: { ...hp, temp, current } },
      activeEffects,
      concentration,
      rollLog: this.appendLogs(sheet.rollLog, logs),
    };
  }

  saveModifier(character: SheetData['character'], ability: AbilityCode): number {
    const entry = character.abilities.find((row) => row.ability === ability);
    const modifier = abilityModifier(effectiveAbilityScore(character, ability));
    return entry?.proficient === true ? modifier + this.proficiencyBonus(character) : modifier;
  }

  proficiencyBonus(character: SheetData['character']): number {
    const level = character.classes.reduce((sum, entry) => sum + entry.level, 0);
    return 2 + Math.floor((level - 1) / 4);
  }

  // ---- actions and rolls ----

  rollStep(action: ActionDetail, step: ActionStep): void {
    const sheet = this.sheet();
    if (sheet === null) return;
    const name = effectName(action, step);
    if (
      step.kind === 'apply_effect' &&
      step.concentration &&
      sheet.concentration !== null &&
      sheet.concentration.name !== name
    ) {
      this.pendingReplace.set({ action, step });
      return;
    }
    this.applyRoll(sheet, action, step);
  }

  /** The player accepted ending the current concentration in favour of the
   *  pending action's effect. */
  confirmReplace(): void {
    const pending = this.pendingReplace();
    this.pendingReplace.set(null);
    const sheet = this.sheet();
    if (pending === null || sheet === null) return;
    this.applyRoll(sheet, pending.action, pending.step);
  }

  cancelReplace(): void {
    this.pendingReplace.set(null);
  }

  private applyRoll(sheet: SheetData, action: ActionDetail, step: ActionStep): void {
    const character = this.character();
    if (character === null) return;
    const entries = this.rollsFor(character, action, step);
    // An applied effect logs itself, so it is the one step with no roll entry.
    if (entries.length === 0 && step.kind !== 'apply_effect') return;
    this.update((current) => this.applyAction(current, action, step, entries));
  }

  /** A roll also spends the action's costs and starts the effect its step
   *  declares. The app warns (the log says what happened) but never blocks. */
  private applyAction(
    sheet: SheetData,
    action: ActionDetail,
    step: ActionStep,
    entries: readonly CharacterRollLogEntry[],
  ): SheetData {
    let next: SheetData = {
      ...sheet,
      rollLog: this.appendLogs(sheet.rollLog, entries),
    };
    for (const cost of action.costs) next = this.applyCost(next, cost);
    if ((step.kind === 'spend' || step.kind === 'regain') && step.resource !== null) {
      const amount = step.amount ?? 1;
      next = this.adjustResource(next, step.resource, step.kind === 'spend' ? amount : -amount);
    }
    if (step.kind !== 'apply_effect') return next;
    return this.applyEffect(next, action, step);
  }

  private applyCost(sheet: SheetData, cost: SheetData['actions'][number]['costs'][number]): SheetData {
    if (cost.kind === 'resource' && cost.resource !== null) {
      return this.adjustResource(sheet, cost.resource, cost.amount);
    }
    if (cost.kind === 'spell_slot') {
      return this.adjustSlot(sheet, cost.level ?? 1, cost.amount);
    }
    return sheet;
  }

  private adjustResource(sheet: SheetData, ref: string, amount: number): SheetData {
    return {
      ...sheet,
      resources: sheet.resources.map((resource) =>
        resource.ref === ref
          ? { ...resource, spent: Math.max(0, resource.spent + amount) }
          : resource,
      ),
    };
  }

  private adjustSlot(sheet: SheetData, level: number, amount: number): SheetData {
    const rows = sheet.spellSlots.map((entry) => entry);
    const existing = rows.find(
      (entry) => entry.pool === 'spellcasting' && entry.slotLevel === level,
    );
    if (existing === undefined) {
      rows.push({
        pool: 'spellcasting',
        slotLevel: level,
        spent: Math.max(0, amount),
        shortRestGeneration: 0,
        longRestGeneration: 0,
      });
      return { ...sheet, spellSlots: rows };
    }
    return {
      ...sheet,
      spellSlots: rows.map((entry) =>
        entry.pool === 'spellcasting' && entry.slotLevel === level
          ? { ...entry, spent: Math.max(0, entry.spent + amount) }
          : entry,
      ),
    };
  }

  private applyEffect(
    sheet: SheetData,
    action: ActionDetail,
    step: ActionStep,
  ): SheetData {
    const name = effectName(action, step);
    const id = sheet.activeEffects.reduce((max, effect) => Math.max(max, effect.id), 0) + 1;
    const remaining = step.duration === null ? null : durationToRounds(step.duration);
    const effect = {
      id,
      spell: null,
      feature: null,
      item: null,
      name,
      durationKind: step.duration?.kind ?? 'manual',
      durationAmount: step.duration?.amount ?? null,
      remaining,
      expiresOn: step.duration?.expiresOn ?? 'turn_end',
      concentration: step.concentration,
      note: step.note,
      startedRound: sheet.combat.round,
    };
    let concentration = sheet.concentration;
    let activeEffects = sheet.activeEffects;
    if (step.concentration) {
      activeEffects = withoutConcentration(activeEffects, sheet.concentration);
      concentration = {
        spell: null,
        feature: null,
        item: null,
        name,
        startedRound: sheet.combat.round,
        durationKind: effect.durationKind,
        remaining,
        note: step.note,
      };
    }
    return {
      ...sheet,
      activeEffects: [...activeEffects, effect],
      concentration,
      rollLog: this.appendLogs(sheet.rollLog, [logEntry(`Applied: ${name}`, 'other')]),
    };
  }

  /** One entry per thing the step rolls. An attack rolls its own damage too,
   *  because the pack declares the dice beside the attack. */
  private rollsFor(
    character: SheetData['character'],
    action: ActionDetail,
    step: ActionStep,
  ): CharacterRollLogEntry[] {
    if (step.kind === 'note') {
      return [logEntry(`${action.name}: ${step.label}`, 'other')];
    }
    if (step.kind === 'attack') {
      const modifier =
        step.ability === null ? step.bonus : this.saveModifier(character, step.ability) + step.bonus;
      const roll = rollD20(modifier);
      return [
        {
          ...logEntry(`${action.name} attack`, 'attack'),
          formula: 'd20',
          total: roll.total,
          detail: roll.natural === 20 ? 'natural 20' : roll.natural === 1 ? 'natural 1' : null,
        },
        ...this.damageEntries(action, step),
      ];
    }
    if (step.kind === 'save' || step.kind === 'check') {
      const modifier = step.ability === null ? step.bonus : this.saveModifier(character, step.ability);
      const roll = rollD20(modifier);
      return [
        {
          ...logEntry(`${action.name} ${step.kind}`, step.kind === 'save' ? 'save' : 'check'),
          formula: 'd20',
          total: roll.total,
          detail: step.dc === null ? null : `DC ${step.dc}`,
        },
      ];
    }
    if (step.kind === 'damage' || step.kind === 'heal') {
      if (step.dice === null) return [];
      const roll = rollDice(step.dice);
      if (roll === null) return [];
      return [
        {
          ...logEntry(`${action.name} ${step.kind}`, 'damage'),
          formula: step.dice,
          total: roll.total,
          detail: roll.dice.join(', '),
        },
      ];
    }
    if (step.kind === 'spend' || step.kind === 'regain') {
      return [logEntry(`${action.name}: ${step.label}`, 'other')];
    }
    return [];
  }

  private damageEntries(
    action: ActionDetail,
    step: ActionStep,
  ): CharacterRollLogEntry[] {
    const entries: CharacterRollLogEntry[] = [];
    for (const damage of step.damage) {
      const roll = rollDice(damage.dice);
      if (roll === null) continue;
      entries.push({
        ...logEntry(`${action.name} damage`, 'damage'),
        formula: damage.dice,
        total: roll.total,
        detail: shortRef(damage.type),
      });
    }
    return entries;
  }

  // ---- save ----

  private update(update: (sheet: SheetData) => SheetData): void {
    const current = this.sheet();
    if (current === null) return;
    const next = update(current);
    this.sheet.set(next);
    this.scheduleSave(next);
  }

  private scheduleSave(sheet: SheetData): void {
    if (this.saveTimer !== null) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.characters
        .saveCombatState(this.uuid(), {
          hp: sheet.character.hp,
          inspiration: sheet.character.inspiration,
          rests: sheet.character.rests,
          resources: sheet.resources.map((resource) => ({
            resource: resource.ref,
            spent: resource.spent,
            maxOverride: resource.maxOverride,
            shortRestGeneration: resource.shortRestGeneration,
            longRestGeneration: resource.longRestGeneration,
          })),
          activeEffects: sheet.activeEffects,
          concentration: sheet.concentration,
          combat: sheet.combat,
          conditions: sheet.conditions,
          uses: sheet.uses,
          spellSlots: sheet.spellSlots,
          rollLog: sheet.rollLog,
          armourClassOverride: sheet.character.rules.armourClassOverride,
          speedOverride: sheet.character.rules.speedOverride,
        })
        .catch((error) => this.problems.set([messageOf(error)]));
    }, 400);
  }

  private appendLogs(
    log: readonly CharacterRollLogEntry[],
    entries: readonly CharacterRollLogEntry[],
  ): CharacterRollLogEntry[] {
    return [...log, ...entries].slice(-200);
  }
}

const ABILITY_NAMES: Record<AbilityCode, string> = {
  STR: 'Strength',
  DEX: 'Dexterity',
  CON: 'Constitution',
  INT: 'Intelligence',
  WIS: 'Wisdom',
  CHA: 'Charisma',
};

const RECOVERY_LABELS: Record<ResourceRecoveryEvent, string> = {
  short_rest: 'Short rest',
  long_rest: 'Long rest',
  turn_start: 'Start of turn',
  initiative: 'Initiative',
  manual: 'Manual',
};

const ACTIVATION_LABELS: Record<ActionDetail['activation'], string> = {
  action: 'Action',
  bonus_action: 'Bonus action',
  reaction: 'Reaction',
  free: 'Free',
  manual: 'Manual',
};

const DURATION_LABELS: Record<ActiveEffect['durationKind'], string> = {
  rounds: 'Rounds',
  minutes: 'Minutes',
  hours: 'Hours',
  until_rest: 'Until a rest',
  until_save: 'Until a save',
  until_dispelled: 'Until dispelled',
  permanent: 'Permanent',
  manual: 'Manual',
};

const EXPIRY_LABELS: Record<ActiveEffect['expiresOn'], string> = {
  turn_start: 'start of turn',
  turn_end: 'end of turn',
};

const STEP_LABELS: Record<ActionStep['kind'], (step: ActionStep) => string> = {
  attack: (step) => join('Attack', step.label, damageText(step.damage)),
  damage: (step) => join('Damage', step.label, step.dice || damageText(step.damage)),
  heal: (step) => join('Heal', step.label, step.dice),
  save: (step) => join('Save', step.ability, step.label) + dcSuffix(step.dc),
  check: (step) => join('Check', step.ability, step.label) + dcSuffix(step.dc),
  apply_effect: (step) => join('Apply', step.label || 'effect'),
  spend: () => 'Spend',
  regain: () => 'Regain',
  note: () => 'Log note',
};

function damageText(damage: ActionStep['damage']): string {
  return damage.map((entry) => `${entry.dice} ${shortRef(entry.type)}`).join(' + ');
}

function dcSuffix(dc: number | null): string {
  if (dc === null) return '';
  return ` · DC ${dc}`;
}

function shortRef(ref: string): string {
  const slash = ref.lastIndexOf('/');
  if (slash === -1) return ref.replaceAll('-', ' ');
  return ref.slice(slash + 1).replaceAll('-', ' ');
}

function join(...parts: (string | null | undefined)[]): string {
  return parts
    .filter((part) => part !== null && part !== undefined && part !== '')
    .join(' · ');
}

function effectName(action: ActionDetail, step: ActionStep): string {
  if (step.label === '') return action.name;
  return step.label;
}

/** An effect that needed concentration ends with it. */
function withoutConcentration(
  effects: readonly ActiveEffect[],
  concentration: { name: string } | null,
): ActiveEffect[] {
  if (concentration === null) return [...effects];
  return effects.filter(
    (effect) => !(effect.concentration && effect.name === concentration.name),
  );
}

function recovered(
  resource: SheetData['resources'][number],
  event: 'short_rest' | 'long_rest',
): number {
  const recovery = resource.recovery.find((entry) => entry.event === event);
  if (recovery === undefined) return resource.spent;
  if (recovery.amount === undefined) return 0;
  return Math.max(0, resource.spent - recovery.amount);
}

function optionalNumber(value: string): number | null {
  if (value.trim() === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) return null;
  return Math.floor(number);
}

function logEntry(
  label: string,
  kind: CharacterRollLogEntry['kind'],
): CharacterRollLogEntry {  return {
    id: 0,
    createdAt: new Date().toISOString(),
    label,
    kind,
    formula: null,
    total: null,
    detail: null,
    seed: null,
    sourceName: null,
  };
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return 'the sheet could not be saved';
}
