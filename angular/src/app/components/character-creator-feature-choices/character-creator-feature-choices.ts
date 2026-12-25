import { Component, computed, inject, input, output, signal } from '@angular/core';

import {
  featureChoiceGroups,
  optionRows,
  toggleFeatureChoice,
  type ChoiceInputs,
  type OptionRow,
} from '@/characters/creationFeatureChoices';
import { expectedCount } from '@/characters/featureChoices';
import type { MessageRef } from '@/i18n/messages';
import { LocaleService } from '@/locale/locale.service';
import type {
  CharacterFeatureChoice,
  CharacterLanguage,
  CharacterSkill,
  CharacterTool,
  ContentChoice,
  FeatureChoiceDetail,
  FeatureDetail,
  SpellChoice,
} from '@/models/Character';
import type { Ref } from '@/models/ContentPack';

type Translate = (message: MessageRef) => string;

/** One control per feature-declared choice. An open pool uses the installed
 *  content for its kind, so a pack that says "any skill" still gets a list the
 *  player can answer; a kind this version does not know is shown as its text. */
@Component({
  selector: 'app-character-creator-feature-choices',
  templateUrl: './character-creator-feature-choices.html',
  styleUrl: './character-creator-feature-choices.scss',
})
export class CharacterCreatorFeatureChoices {
  protected readonly locale = inject(LocaleService);
  private readonly t: Translate = (message) => this.locale.t(message);

  /** Off where the rules text is already on screen beside the picks. */
  describe = input(true);

  features = input.required<readonly FeatureDetail[]>();
  level = input.required<number>();
  /** The character's proficiency bonus, for a choice counted by it. */
  proficiencyBonus = input(2);
  choices = input.required<readonly CharacterFeatureChoice[]>();
  proficientSkills = input<readonly CharacterSkill[]>([]);
  heldTools = input<readonly CharacterTool[]>([]);
  heldLanguages = input<readonly CharacterLanguage[]>([]);
  /** The spells a `spell` or `spellbook` choice may name. The page filters
   *  them to this class level, because the pool is content, not prose. */
  spells = input<readonly SpellChoice[]>([]);
  /** The refs in the character's book, for a choice whose pool is the book. */
  bookSpells = input<readonly string[]>([]);
  /** Every installed class's list, for a choice whose pool crosses classes. */
  allSpells = input<readonly SpellChoice[]>([]);
  /** The class's own maximum spell level, the fallback when a choice names no
   *  band. */
  maxSpellLevel = input(9);
  /** The installed pools an open choice falls back to. */
  skills = input<readonly ContentChoice[]>([]);
  tools = input<readonly ContentChoice[]>([]);
  languages = input<readonly ContentChoice[]>([]);
  originFeats = input<readonly ContentChoice[]>([]);
  /** Origin feats another part of creation already granted. They stay in the
   *  list with a note so an old pick can be removed, but cannot be added. */
  excludedFeats = input<readonly string[]>([]);
  invocations = input<readonly ContentChoice[]>([]);

  choicesChanged = output<CharacterFeatureChoice[]>();

  /** One option's text is open at a time; the picker is a scan, not a wall of
   *  prose. */
  readonly expanded = signal<string | null>(null);

  private readonly inputs = computed<ChoiceInputs>(() => ({
    features: this.features(),
    level: this.level(),
    proficiencyBonus: this.proficiencyBonus(),
    choices: this.choices(),
    proficientSkills: this.proficientSkills(),
    heldTools: this.heldTools(),
    heldLanguages: this.heldLanguages(),
    spells: this.spells(),
    bookSpells: this.bookSpells(),
    allSpells: this.allSpells(),
    maxSpellLevel: this.maxSpellLevel(),
    skills: this.skills(),
    tools: this.tools(),
    languages: this.languages(),
    originFeats: this.originFeats(),
    excludedFeats: this.excludedFeats(),
    invocations: this.invocations(),
  }));

  readonly groups = computed(() => featureChoiceGroups(this.inputs(), this.t));

  expected(choice: FeatureChoiceDetail): number {
    return expectedCount(choice, this.level(), this.proficiencyBonus());
  }

  rows(choice: FeatureChoiceDetail): OptionRow[] {
    return optionRows(this.inputs(), choice, this.t);
  }

  toggle(
    feature: FeatureDetail,
    key: string,
    kind: string,
    ref: string,
    checked: boolean,
  ): void {
    const next = toggleFeatureChoice(this.inputs(), feature.ref, key, kind, ref, checked);
    if (next !== null) this.choicesChanged.emit(next);
  }

  toggleRow(feature: Ref, key: string, target: string): void {
    const open = rowKey(feature, key, target);
    if (this.expanded() === open) {
      this.expanded.set(null);
      return;
    }
    this.expanded.set(open);
  }

  isOpen(feature: Ref, key: string, target: string): boolean {
    return this.expanded() === rowKey(feature, key, target);
  }
}

function rowKey(feature: Ref, key: string, target: string): string {
  return `${feature}|${key}|${target}`;
}
