import { Component, inject, input, output } from '@angular/core';

import type { MessageRef } from '@/i18n/messages';
import { LocaleService } from '@/locale/locale.service';
import { conditionLabel, languageLabel, skillLabel, toolLabel } from '@/locale/vocabulary';
import type {
  CharacterCondition,
  CharacterIdentity,
  CharacterLanguage,
  CharacterSkill,
  CharacterTool,
  CreationContent,
  ProficiencyPlan,
} from '@/models/Character';

type Translate = (message: MessageRef) => string;

type IdentityField = keyof CharacterIdentity;

/** The steps after equipment: the proficiencies the background and class
 *  grant, the languages the player adds, the narrative identity fields, and
 *  any conditions the character starts with. Fixed grants are locked; a class
 *  choice is a pool with a count. */
@Component({
  selector: 'app-character-creator-details',
  templateUrl: './character-creator-details.html',
  styleUrl: './character-creator-details.scss',
})
export class CharacterCreatorDetails {
  protected readonly locale = inject(LocaleService);
  private readonly t: Translate = (message) => this.locale.t(message);

  content = input.required<CreationContent>();
  plan = input.required<ProficiencyPlan>();
  skills = input.required<CharacterSkill[]>();
  tools = input.required<CharacterTool[]>();
  languages = input.required<CharacterLanguage[]>();
  identity = input.required<CharacterIdentity>();
  conditions = input.required<CharacterCondition[]>();
  /** Proficiencies a feature choice owns; they are not "unoffered". */
  ownedSkills = input<string[]>([]);
  ownedTools = input<string[]>([]);

  skillsChanged = output<CharacterSkill[]>();
  toolsChanged = output<CharacterTool[]>();
  languagesChanged = output<CharacterLanguage[]>();
  identityChanged = output<CharacterIdentity>();
  conditionsChanged = output<CharacterCondition[]>();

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
   *  silently rewritten. A skill a feature choice owns is allowed. */
  otherSkills(): { ref: string; name: string }[] {
    const allowed = new Set([
      ...this.plan().grantedSkills.map((entry) => entry.ref),
      ...(this.plan().skillChoice?.from ?? []).map((entry) => entry.ref),
      ...this.ownedSkills(),
    ]);
    return this.skills()
      .filter((entry) => !allowed.has(entry.skill))
      .map((entry) => ({ ref: entry.skill, name: this.skillName(entry.skill) }));
  }

  otherTools(): { ref: string; name: string }[] {
    const allowed = new Set([
      ...this.plan().grantedTools.map((entry) => entry.ref),
      ...(this.plan().toolChoice?.from ?? []).map((entry) => entry.ref),
      ...this.ownedTools(),
    ]);
    return this.tools()
      .filter((entry) => !allowed.has(entry.tool))
      .map((entry) => ({ ref: entry.tool, name: this.toolName(entry.tool) }));
  }

  /** The standard vocabulary is named by the catalogue; a pack skill keeps its
   *  own name. */
  skillName(ref: string): string {
    const name = this.content().skills.find((entry) => entry.ref === ref)?.name ?? ref;
    return skillLabel(ref, name, this.t);
  }

  toolName(ref: string): string {
    const name = this.content().tools.find((entry) => entry.ref === ref)?.name ?? ref;
    return toolLabel(ref, name, this.t);
  }

  languageName(ref: string): string {
    const name = this.content().languages.find((entry) => entry.ref === ref)?.name ?? ref;
    return languageLabel(ref, name, this.t);
  }

  conditionName(ref: string): string {
    const name = this.content().conditions.find((entry) => entry.ref === ref)?.name ?? ref;
    return conditionLabel(ref, name, this.t);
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

  isLanguage(ref: string): boolean {
    return this.languages().some((entry) => entry.language === ref);
  }

  toggleLanguage(ref: string, checked: boolean): void {
    const current = this.languages();
    if (!checked) {
      this.languagesChanged.emit(current.filter((entry) => entry.language !== ref));
      return;
    }
    if (this.isLanguage(ref)) return;
    this.languagesChanged.emit([...current, { language: ref }]);
  }

  /** An empty box stores null: the identity fields are optional roleplaying
   *  aids, not validation gates. */
  setIdentity(field: IdentityField, value: string): void {
    this.identityChanged.emit({
      ...this.identity(),
      [field]: value === '' ? null : value,
    });
  }

  private emitSkills(selected: Set<string>): void {
    const granted = this.plan().grantedSkills.map((entry) => entry.ref);
    const refs = [...new Set([...granted, ...selected])];
    const expertise = new Set(
      this.skills().filter((entry) => entry.expertise).map((entry) => entry.skill),
    );
    this.skillsChanged.emit(
      refs.map((skill) => ({ skill, proficient: true, expertise: expertise.has(skill) })),
    );
  }

  /** Expertise is a state on a skill the character already has. */
  isExpertise(ref: string): boolean {
    return this.skills().some((entry) => entry.skill === ref && entry.expertise);
  }

  toggleExpertise(ref: string, checked: boolean): void {
    this.skillsChanged.emit(
      this.skills().map((entry) => {
        if (entry.skill !== ref) return entry;
        return { ...entry, expertise: checked };
      }),
    );
  }

  proficientSkills(): CharacterSkill[] {
    return this.skills().filter((entry) => entry.proficient);
  }

  private emitTools(selected: Set<string>): void {
    const granted = this.plan().grantedTools.map((entry) => entry.ref);
    const refs = [...new Set([...granted, ...selected])];
    this.toolsChanged.emit(refs.map((tool) => ({ tool, proficient: true })));
  }
}
