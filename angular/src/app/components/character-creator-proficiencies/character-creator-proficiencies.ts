import { Component, computed, inject, input, output } from '@angular/core';

import { skillGroup, toggleSkill, toggleTool, toolGroup } from '@/characters/creationDetails';
import type { MessageRef } from '@/i18n/messages';
import { LocaleService } from '@/locale/locale.service';
import type {
  CharacterSkill,
  CharacterTool,
  CreationContent,
  ProficiencyPlan,
} from '@/models/Character';

type Translate = (message: MessageRef) => string;

/** The skills and tools the class and background grant or let you choose,
 *  asked where the class is picked. Fixed grants are locked; a class choice is
 *  a pool with a count. */
@Component({
  selector: 'app-character-creator-proficiencies',
  templateUrl: './character-creator-proficiencies.html',
  styleUrl: './character-creator-proficiencies.scss',
})
export class CharacterCreatorProficiencies {
  protected readonly locale = inject(LocaleService);
  private readonly t: Translate = (message) => this.locale.t(message);

  content = input.required<CreationContent>();
  plan = input.required<ProficiencyPlan>();
  skills = input.required<CharacterSkill[]>();
  tools = input.required<CharacterTool[]>();
  /** Proficiencies a feature choice owns; they are not "unoffered". */
  ownedSkills = input<string[]>([]);
  ownedTools = input<string[]>([]);

  skillsChanged = output<CharacterSkill[]>();
  toolsChanged = output<CharacterTool[]>();

  readonly skillView = computed(() =>
    skillGroup(this.plan(), this.skills(), this.ownedSkills(), this.content().skills, this.t),
  );

  readonly toolView = computed(() =>
    toolGroup(this.plan(), this.tools(), this.ownedTools(), this.content().tools, this.t),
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
}
