import { Component, computed, inject, input, output } from '@angular/core';

import { toggleSkill, toggleTool } from '@/characters/creationDetails';
import type { StepProficiencies } from '@/characters/stepProficiencies';
import { LocaleService } from '@/locale/locale.service';
import type { CharacterSkill, CharacterTool } from '@/models/Character';

/** The skills and tools one creation step grants or lets the player choose.
 *  Fixed grants are locked; a choice is a pool with a count. */
@Component({
  selector: 'app-character-creator-proficiencies',
  templateUrl: './character-creator-proficiencies.html',
  styleUrl: './character-creator-proficiencies.scss',
})
export class CharacterCreatorProficiencies {
  protected readonly locale = inject(LocaleService);

  view = input.required<StepProficiencies>();
  skills = input.required<CharacterSkill[]>();
  tools = input.required<CharacterTool[]>();
  /** Proficiencies a feature choice owns; they are not "unoffered". */
  ownedSkills = input<string[]>([]);
  ownedTools = input<string[]>([]);

  skillsChanged = output<CharacterSkill[]>();
  toolsChanged = output<CharacterTool[]>();

  readonly skillView = computed(() => this.view().skills);

  readonly toolView = computed(() => this.view().tools);

  isSkillSelected(ref: string): boolean {
    return this.skills().some((entry) => entry.skill === ref);
  }

  toggleSkill(ref: string, checked: boolean): void {
    const next = toggleSkill(this.view().plan, this.skills(), ref, checked, this.ownedSkills());
    if (next !== null) this.skillsChanged.emit(next);
  }

  toggleTool(ref: string, checked: boolean): void {
    const next = toggleTool(this.view().plan, this.tools(), ref, checked, this.ownedTools());
    if (next !== null) this.toolsChanged.emit(next);
  }
}
