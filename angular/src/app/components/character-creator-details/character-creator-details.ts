import { Component, computed, input, output, signal } from '@angular/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';

import type {
  CharacterBackgroundAsi,
  CharacterCondition,
  CharacterItem,
  CharacterOriginFeat,
  CharacterSkill,
  CharacterTool,
  ContentChoice,
  CreationContent,
  ProficiencyPlan,
} from '@/models/Character';
import type { AbilityCode } from '@/models/ContentPack';

type Distribution = '2/1/1' | '1/1/1';

/** The steps after origin and class: background bonuses, the Origin feat,
 *  proficiencies, carried items and conditions. Fixed grants are locked; a
 *  class choice is a pool with a count. */
@Component({
  selector: 'app-character-creator-details',
  imports: [MatFormFieldModule, MatSelectModule],
  templateUrl: './character-creator-details.html',
  styleUrl: './character-creator-details.scss',
})
export class CharacterCreatorDetails {
  content = input.required<CreationContent>();
  backgroundAbilities = input.required<AbilityCode[]>();
  originFeatChoices = input.required<ContentChoice[]>();
  plan = input.required<ProficiencyPlan>();
  backgroundAsi = input.required<CharacterBackgroundAsi[]>();
  originFeats = input.required<CharacterOriginFeat[]>();
  skills = input.required<CharacterSkill[]>();
  tools = input.required<CharacterTool[]>();
  items = input.required<CharacterItem[]>();
  conditions = input.required<CharacterCondition[]>();

  backgroundAsiChanged = output<CharacterBackgroundAsi[]>();
  originFeatsChanged = output<CharacterOriginFeat[]>();
  skillsChanged = output<CharacterSkill[]>();
  toolsChanged = output<CharacterTool[]>();
  itemsChanged = output<CharacterItem[]>();
  conditionsChanged = output<CharacterCondition[]>();

  private readonly preferredDistribution = signal<Distribution | null>(null);

  readonly distribution = computed<Distribution>(() => {
    const preferred = this.preferredDistribution();
    if (preferred !== null) return preferred;
    return this.backgroundAsi().some((entry) => entry.bonus === 2) ? '2/1/1' : '1/1/1';
  });

  readonly itemFilter = signal('');

  readonly filteredItems = computed(() => {
    const query = this.itemFilter().trim().toLowerCase();
    if (query === '') return this.content().items;
    return this.content().items.filter((item) => item.name.toLowerCase().includes(query));
  });

  isBackgroundAbility(code: AbilityCode): boolean {
    return this.backgroundAsi().some((entry) => entry.ability === code);
  }

  plusTwoAbility(): AbilityCode | null {
    return this.backgroundAsi().find((entry) => entry.bonus === 2)?.ability ?? null;
  }

  setDistribution(distribution: Distribution): void {
    this.preferredDistribution.set(distribution);
    const current = this.backgroundAsi();
    if (current.length === 0) return;
    if (distribution === '1/1/1') {
      this.backgroundAsiChanged.emit(current.map((entry) => ({ ...entry, bonus: 1 })));
      return;
    }
    const plusTwo = this.plusTwoAbility() ?? current[0].ability;
    this.backgroundAsiChanged.emit(
      current.map((entry) => ({
        ...entry,
        bonus: entry.ability === plusTwo ? 2 : 1,
      })),
    );
  }

  toggleBackgroundAbility(code: AbilityCode, checked: boolean): void {
    const current = this.backgroundAsi();
    if (!checked) {
      this.backgroundAsiChanged.emit(current.filter((entry) => entry.ability !== code));
      return;
    }
    if (current.length >= 3) return;
    const wantsPlusTwo = this.distribution() === '2/1/1' && this.plusTwoAbility() === null;
    this.backgroundAsiChanged.emit([
      ...current,
      { ability: code, bonus: wantsPlusTwo ? 2 : 1 },
    ]);
  }

  setPlusTwo(code: AbilityCode): void {
    this.backgroundAsiChanged.emit(
      this.backgroundAsi().map((entry) => ({
        ...entry,
        bonus: entry.ability === code ? 2 : 1,
      })),
    );
  }

  originFeat(): string | null {
    return this.originFeats()[0]?.feat ?? null;
  }

  choseOriginFeat(ref: string | null): void {
    if (ref === null) {
      this.originFeatsChanged.emit([]);
      return;
    }
    this.originFeatsChanged.emit([{ feat: ref, origin: 'background' }]);
  }

  skillChoiceCount(): number {
    const choice = this.plan().skillChoice;
    if (choice === null) return 0;
    const pool = new Set(choice.from.map((entry) => entry.ref));
    return this.skills().filter((entry) => pool.has(entry.skill)).length;
  }

  toolChoiceCount(): number {
    const choice = this.plan().toolChoice;
    if (choice === null) return 0;
    const pool = new Set(choice.from.map((entry) => entry.ref));
    return this.tools().filter((entry) => pool.has(entry.tool)).length;
  }

  isSkillSelected(ref: string): boolean {
    return this.skills().some((entry) => entry.skill === ref);
  }

  isToolSelected(ref: string): boolean {
    return this.tools().some((entry) => entry.tool === ref);
  }

  toggleSkill(ref: string, checked: boolean): void {
    const choice = this.plan().skillChoice;
    const granted = new Set(this.plan().grantedSkills.map((entry) => entry.ref));
    if (granted.has(ref)) {
      if (!checked) return;
      const next = new Set(this.skills().map((entry) => entry.skill));
      next.add(ref);
      this.emitSkills(next);
      return;
    }
    if (checked) {
      if (choice === null || !choice.from.some((entry) => entry.ref === ref)) return;
      if (this.skillChoiceCount() >= choice.choose) return;
    }
    const next = new Set(this.skills().map((entry) => entry.skill));
    if (checked) {
      next.add(ref);
    } else {
      next.delete(ref);
    }
    this.emitSkills(next);
  }

  toggleTool(ref: string, checked: boolean): void {
    const choice = this.plan().toolChoice;
    const granted = new Set(this.plan().grantedTools.map((entry) => entry.ref));
    if (granted.has(ref)) {
      if (!checked) return;
      const next = new Set(this.tools().map((entry) => entry.tool));
      next.add(ref);
      this.emitTools(next);
      return;
    }
    if (checked) {
      if (choice === null || !choice.from.some((entry) => entry.ref === ref)) return;
      if (this.toolChoiceCount() >= choice.choose) return;
    }
    const next = new Set(this.tools().map((entry) => entry.tool));
    if (checked) {
      next.add(ref);
    } else {
      next.delete(ref);
    }
    this.emitTools(next);
  }

  /** Selected skills that the current background and class do not allow.
   *  They are shown so an older character can be corrected instead of
   *  silently rewritten. */
  otherSkills(): { ref: string; name: string }[] {
    const allowed = new Set([
      ...this.plan().grantedSkills.map((entry) => entry.ref),
      ...(this.plan().skillChoice?.from ?? []).map((entry) => entry.ref),
    ]);
    return this.skills()
      .filter((entry) => !allowed.has(entry.skill))
      .map((entry) => ({ ref: entry.skill, name: this.skillName(entry.skill) }));
  }

  otherTools(): { ref: string; name: string }[] {
    const allowed = new Set([
      ...this.plan().grantedTools.map((entry) => entry.ref),
      ...(this.plan().toolChoice?.from ?? []).map((entry) => entry.ref),
    ]);
    return this.tools()
      .filter((entry) => !allowed.has(entry.tool))
      .map((entry) => ({ ref: entry.tool, name: this.toolName(entry.tool) }));
  }

  skillName(ref: string): string {
    return this.content().skills.find((entry) => entry.ref === ref)?.name ?? ref;
  }

  toolName(ref: string): string {
    return this.content().tools.find((entry) => entry.ref === ref)?.name ?? ref;
  }

  itemQuantity(ref: string): number {
    return this.items().find((entry) => entry.item === ref)?.quantity ?? 0;
  }

  setItemQuantity(ref: string, value: string): void {
    const quantity = Number(value);
    if (!Number.isInteger(quantity)) return;
    const current = this.items();
    if (quantity < 1) {
      this.itemsChanged.emit(current.filter((entry) => entry.item !== ref));
      return;
    }
    const existing = current.find((entry) => entry.item === ref);
    if (existing === undefined) {
      this.itemsChanged.emit([...current, { item: ref, quantity, equipped: false, attuned: false }]);
      return;
    }
    this.itemsChanged.emit(
      current.map((entry) => (entry.item === ref ? { ...entry, quantity } : entry)),
    );
  }

  isCondition(ref: string): boolean {
    return this.conditions().some((entry) => entry.condition === ref);
  }

  toggleCondition(ref: string, checked: boolean): void {
    const current = this.conditions();
    if (checked) {
      this.conditionsChanged.emit([
        ...current,
        { condition: ref, remainingRounds: null, severity: 1 },
      ]);
      return;
    }
    this.conditionsChanged.emit(current.filter((entry) => entry.condition !== ref));
  }

  private emitSkills(selected: Set<string>): void {
    const granted = this.plan().grantedSkills.map((entry) => entry.ref);
    const refs = [...new Set([...granted, ...selected])];
    this.skillsChanged.emit(refs.map((skill) => ({ skill, proficient: true })));
  }

  private emitTools(selected: Set<string>): void {
    const granted = this.plan().grantedTools.map((entry) => entry.ref);
    const refs = [...new Set([...granted, ...selected])];
    this.toolsChanged.emit(refs.map((tool) => ({ tool, proficient: true })));
  }
}
