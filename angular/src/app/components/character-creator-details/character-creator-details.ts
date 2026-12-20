import { Component, computed, inject, input, output } from '@angular/core';

import {
  conditionRows,
  identityWith,
  languageRows,
  skillGroup,
  toggleCondition,
  toggleLanguage,
  toggleSkill,
  toggleTool,
  toolGroup,
} from '@/characters/creationDetails';
import type { MessageRef } from '@/i18n/messages';
import { LocaleService } from '@/locale/locale.service';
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

  readonly skillView = computed(() =>
    skillGroup(this.plan(), this.skills(), this.ownedSkills(), this.content().skills, this.t),
  );

  readonly toolView = computed(() =>
    toolGroup(this.plan(), this.tools(), this.ownedTools(), this.content().tools, this.t),
  );

  readonly languageView = computed(() =>
    languageRows(this.content().languages, this.languages(), this.t),
  );

  readonly conditionView = computed(() =>
    conditionRows(this.content().conditions, this.conditions(), this.t),
  );

  isSkillSelected(ref: string): boolean {
    return this.skills().some((entry) => entry.skill === ref);
  }

  toggleSkill(ref: string, checked: boolean): void {
    const next = toggleSkill(this.plan(), this.skills(), ref, checked, this.ownedSkills());
    if (next !== null) this.skillsChanged.emit(next);
  }

  toggleTool(ref: string, checked: boolean): void {
    const next = toggleTool(this.plan(), this.tools(), ref, checked, this.ownedTools());
    if (next !== null) this.toolsChanged.emit(next);
  }

  toggleCondition(ref: string, checked: boolean): void {
    this.conditionsChanged.emit(toggleCondition(this.conditions(), ref, checked));
  }

  toggleLanguage(ref: string, checked: boolean): void {
    const next = toggleLanguage(this.languages(), ref, checked);
    if (next !== null) this.languagesChanged.emit(next);
  }

  setIdentity(field: IdentityField, value: string): void {
    this.identityChanged.emit(identityWith(this.identity(), field, value));
  }
}
