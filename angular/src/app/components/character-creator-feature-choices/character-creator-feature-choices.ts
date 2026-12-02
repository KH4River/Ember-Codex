import { Component, computed, input, output, signal } from '@angular/core';

import { ABILITY_CODES, type CharacterFeatureChoice, type CharacterSkill, type ContentChoice, type FeatureChoiceDetail, type FeatureChoiceOption, type FeatureDetail, type SpellChoice } from '@/models/Character';
import { expectedCount } from '@/characters/featureChoices';
import type { AbilityCode, Ref } from '@/models/ContentPack';

/** One row in a choice list: a pick control, a name, and the text the row
 *  reveals. A text-only option has no ref and no control. */
interface ChoiceRow {
  target: string;
  kind: string;
  ref: string;
  name: string;
  note: string | null;
  text: string | null;
}

const CHOICE_TITLES: Record<string, string> = {
  ability: 'Ability score',
  skill: 'Skill',
  skill_expertise: 'Expertise',
  spell: 'Spell',
  spellbook: 'Spellbook',
  tool: 'Tool',
  language: 'Language',
  origin_feat: 'Origin feat',
  invocation: 'Invocation',
  feature_option: 'Option',
};

/** Kinds whose open pool is answered from installed content. An empty pool is
 *  a real state, not an unknown kind. */
const POOL_KINDS = new Set([
  'ability',
  'skill',
  'skill_expertise',
  'tool',
  'language',
  'origin_feat',
  'invocation',
]);

/** One control per feature-declared choice. An open pool uses the installed
 *  content for its kind, so a pack that says "any skill" still gets a list the
 *  player can answer; a kind this version does not know is shown as its text. */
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
  /** The spells a `spell` or `spellbook` choice may name. The page filters
   *  them to this class level, because the pool is content, not prose. */
  spells = input<SpellChoice[]>([]);
  /** The installed pools an open choice falls back to. */
  skills = input<ContentChoice[]>([]);
  tools = input<ContentChoice[]>([]);
  languages = input<ContentChoice[]>([]);
  originFeats = input<ContentChoice[]>([]);
  /** Origin feats another part of creation already granted. They stay in the
   *  list with a note so an old pick can be removed, but cannot be added. */
  excludedFeats = input<readonly string[]>([]);
  invocations = input<ContentChoice[]>([]);

  choicesChanged = output<CharacterFeatureChoice[]>();

  readonly abilityCodes = ABILITY_CODES;

  /** One option's text is open at a time; the picker is a scan, not a wall of
   *  prose. */
  readonly expanded = signal<string | null>(null);

  /** Only a proficient skill can gain Expertise. An imported character can
   *  carry a non-proficient row, and the picker must not offer it. */
  readonly expertiseSkills = computed(() =>
    this.proficientSkills().filter((entry) => entry.proficient),
  );

  picksFor(feature: string, key: string): CharacterFeatureChoice[] {
    return this.choices().filter(
      (pick) => pick.feature === feature && pick.choiceKey === key,
    );
  }

  expected(choice: FeatureChoiceDetail): number {
    return expectedCount(choice, this.level());
  }

  choiceTitle(choice: FeatureChoiceDetail): string {
    const title = CHOICE_TITLES[choice.kind];
    if (title !== undefined) return title;
    return titleCase(choice.kind);
  }

  isPicked(feature: string, key: string, ref: string, kind: string): boolean {
    return this.picksFor(feature, key).some((pick) => {
      return payloadRef(pick) === `${payloadKind(kind)}:${ref}`;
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
    if (checked && kind === 'origin_feat' && this.excludedFeats().includes(ref)) return;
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

  /** The rows of one choice, in the order the picker draws them. A declared
   *  option list wins; an open pool is answered from installed content. */
  rows(choice: FeatureChoiceDetail): ChoiceRow[] {
    const rows =
      choice.options.length > 0
        ? choice.options.map((option) => namedRow(choice, option))
        : this.poolRows(choice.kind);
    if (choice.kind !== 'origin_feat') return rows;
    return rows.map((row) =>
      this.excludedFeats().includes(row.ref)
        ? { ...row, note: 'Already chosen elsewhere' }
        : row,
    );
  }

  /** An origin feat another step already granted is shown but cannot be added
   *  again; an old pick of it stays clickable so it can be removed. */
  isExcluded(choice: FeatureChoiceDetail, row: ChoiceRow): boolean {
    if (choice.kind !== 'origin_feat') return false;
    return this.excludedFeats().includes(row.ref);
  }

  /** The name a stored pick answers to, so the summary reads as the player's
   *  own words rather than a ref. */
  pickName(choice: FeatureChoiceDetail, pick: CharacterFeatureChoice): string {
    if ('ability' in pick.payload) return pick.payload.ability;
    if ('valueText' in pick.payload) return pick.payload.valueText;
    const ref = payloadTarget(pick);
    const row = this.rows(choice).find((entry) => entry.ref === ref);
    if (row !== undefined) return row.name;
    return ref;
  }

  /** Why a choice has no rows. An empty spell pool names the missing content;
   *  an unknown kind stays read-only instead of inventing a list. */
  poolMessage(choice: FeatureChoiceDetail): string | null {
    if (this.rows(choice).length > 0) return null;
    if (choice.kind === 'spell' || choice.kind === 'spellbook') {
      return 'No spells are installed for this class.';
    }
    if (POOL_KINDS.has(choice.kind)) return null;
    return 'This pack leaves the pool open. Record the pick on the sheet; the choice is kept as written.';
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

  readonly abilityOptions = computed(() => this.abilityCodes);

  /** A book holds leveled spells only; a plain `spell` choice may take a
   *  cantrip too, which is how Thaumaturge and Magician grant one. */
  spellPool(kind: string): SpellChoice[] {
    if (kind === 'spellbook') {
      return this.spells().filter((spell) => spell.level > 0);
    }
    return this.spells();
  }

  hasOpenPool(choice: { options: readonly unknown[] }): boolean {
    return choice.options.length === 0;
  }

  private poolRows(kind: string): ChoiceRow[] {
    if (kind === 'ability') {
      return this.abilityCodes.map((ability) => poolRow('ability', ability, ability));
    }
    if (kind === 'skill_expertise') {
      return this.expertiseSkills().map((entry) =>
        poolRow('skill', entry.skill, entry.skill),
      );
    }
    if (kind === 'spell' || kind === 'spellbook') {
      return this.spellPool(kind).map((spell) => ({
        target: spell.ref,
        kind,
        ref: spell.ref,
        name: spell.name,
        note: `Level ${spell.level}`,
        text: spell.description,
      }));
    }
    if (kind === 'skill') return contentRows(this.skills(), 'skill');
    if (kind === 'tool') return contentRows(this.tools(), 'tool');
    if (kind === 'language') return contentRows(this.languages(), 'language');
    if (kind === 'origin_feat') return contentRows(this.originFeats(), 'origin_feat');
    if (kind === 'invocation') return contentRows(this.invocations(), 'invocation');
    return [];
  }
}

function namedRow(choice: FeatureChoiceDetail, option: FeatureChoiceOption): ChoiceRow {
  const name = option.name !== '' ? option.name : option.text ?? '';
  return {
    target: option.ref ?? name,
    kind: choice.kind,
    ref: option.ref ?? '',
    name,
    note: null,
    text: option.description,
  };
}

function poolRow(kind: string, ref: string, name: string): ChoiceRow {
  return { target: ref, kind, ref, name, note: null, text: null };
}

function contentRows(entries: readonly ContentChoice[], kind: string): ChoiceRow[] {
  return entries.map((entry) => poolRow(kind, entry.ref, entry.name));
}

function rowKey(feature: Ref, key: string, target: string): string {
  return `${feature}|${key}|${target}`;
}

function titleCase(value: string): string {
  return value
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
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
  if ('ability' in pick.payload) return `ability:${pick.payload.ability}`;
  return `${payloadKind(payloadField(pick))}:${payloadTarget(pick)}`;
}

/** The payload's own vocabulary, named the way `payloadFor` takes it. */
function payloadField(pick: CharacterFeatureChoice): string {
  if ('skill' in pick.payload) return 'skill';
  if ('tool' in pick.payload) return 'tool';
  if ('language' in pick.payload) return 'language';
  if ('feat' in pick.payload) return 'origin_feat';
  if ('spell' in pick.payload) return 'spell';
  if ('feature' in pick.payload) return 'feature_option';
  if ('invocation' in pick.payload) return 'invocation';
  return 'text';
}

function payloadTarget(pick: CharacterFeatureChoice): string {
  if ('skill' in pick.payload) return pick.payload.skill;
  if ('tool' in pick.payload) return pick.payload.tool;
  if ('language' in pick.payload) return pick.payload.language;
  if ('feat' in pick.payload) return pick.payload.feat;
  if ('spell' in pick.payload) return pick.payload.spell;
  if ('feature' in pick.payload) return pick.payload.feature;
  if ('invocation' in pick.payload) return pick.payload.invocation;
  if ('ability' in pick.payload) return pick.payload.ability;
  return pick.payload.valueText;
}

function payloadKind(kind: string): string {
  if (kind === 'spellbook') return 'spell';
  return kind;
}
