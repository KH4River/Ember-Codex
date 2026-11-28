import { Component, computed, input, output } from '@angular/core';

import { ABILITY_CODES, type CharacterFeatureChoice, type CharacterSkill, type FeatureChoiceDetail, type FeatureDetail } from '@/models/Character';
import { expectedCount } from '@/characters/featureChoices';
import type { AbilityCode } from '@/models/ContentPack';

/** One control per feature-declared choice. A pool the pack left open is shown
 *  as its text: the app never invents a legal list from a description. */
@Component({
  selector: 'app-character-creator-feature-choices',
  templateUrl: './character-creator-feature-choices.html',
  styleUrl: './character-creator-feature-choices.scss',
})
export class CharacterCreatorFeatureChoices {
  features = input.required<FeatureDetail[]>();
  level = input.required<number>();
  choices = input.required<CharacterFeatureChoice[]>();
  proficientSkills = input<CharacterSkill[]>([]);

  choicesChanged = output<CharacterFeatureChoice[]>();

  readonly abilityCodes = ABILITY_CODES;

  picksFor(feature: string, key: string): CharacterFeatureChoice[] {
    return this.choices().filter(
      (pick) => pick.feature === feature && pick.choiceKey === key,
    );
  }

  expected(choice: FeatureChoiceDetail): number {
    return expectedCount(choice, this.level());
  }

  isPicked(feature: string, key: string, ref: string, kind: string): boolean {
    return this.picksFor(feature, key).some((pick) => {
      return payloadRef(pick) === `${kind}:${ref}`;
    });
  }

  toggle(
    feature: FeatureDetail,
    key: string,
    kind: string,
    ref: string,
    checked: boolean,
  ): void {
    const choice = (feature.choices ?? []).find((entry) => entry.key === key);
    if (choice === undefined) return;
    const current = this.picksFor(feature.ref, key);
    let next: CharacterFeatureChoice[];
    if (checked) {
      if (current.length >= this.expected(choice)) return;
      next = [
        ...this.choices(),
        {
          feature: feature.ref,
          choiceKey: key,
          pickNo: nextPickNo(current),
          payload: payloadFor(kind, ref),
        },
      ];
    } else {
      next = this.choices().filter(
        (pick) =>
          !(
            pick.feature === feature.ref &&
            pick.choiceKey === key &&
            payloadRef(pick) === `${kind}:${ref}`
          ),
      );
    }
    this.choicesChanged.emit(next);
  }

  readonly abilityOptions = computed(() => this.abilityCodes);

  hasOpenPool(choice: { options: readonly unknown[] }): boolean {
    return choice.options.length === 0;
  }
}

function nextPickNo(picks: readonly CharacterFeatureChoice[]): number {
  let highest = 0;
  for (const pick of picks) highest = Math.max(highest, pick.pickNo);
  return highest + 1;
}

function payloadFor(kind: string, ref: string): CharacterFeatureChoice['payload'] {
  if (kind === 'ability') return { ability: ref as AbilityCode };
  if (kind === 'skill' || kind === 'skill_expertise') return { skill: ref };
  if (kind === 'tool') return { tool: ref };
  if (kind === 'language') return { language: ref };
  if (kind === 'origin_feat') return { feat: ref };
  if (kind === 'spell' || kind === 'spellbook') return { spell: ref };
  if (kind === 'feature_option') return { feature: ref };
  if (kind === 'invocation') return { invocation: ref };
  return { valueText: ref };
}

function payloadRef(pick: CharacterFeatureChoice): string {
  if ('skill' in pick.payload) return `skill:${pick.payload.skill}`;
  if ('tool' in pick.payload) return `tool:${pick.payload.tool}`;
  if ('language' in pick.payload) return `language:${pick.payload.language}`;
  if ('feat' in pick.payload) return `origin_feat:${pick.payload.feat}`;
  if ('spell' in pick.payload) return `spell:${pick.payload.spell}`;
  if ('ability' in pick.payload) return `ability:${pick.payload.ability}`;
  if ('feature' in pick.payload) return `feature_option:${pick.payload.feature}`;
  if ('invocation' in pick.payload) return `invocation:${pick.payload.invocation}`;
  return `text:${pick.payload.valueText}`;
}
