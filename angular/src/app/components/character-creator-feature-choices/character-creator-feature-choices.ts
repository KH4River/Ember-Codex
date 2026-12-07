import { Component, computed, inject, input, output, signal } from '@angular/core';

import { ABILITY_CODES, type CharacterFeatureChoice, type CharacterSkill, type ContentChoice, type FeatureChoiceDetail, type FeatureChoiceOption, type FeatureDetail, type SpellChoice } from '@/models/Character';
import { expectedCount } from '@/characters/featureChoices';
import type { MessageKey } from '@/i18n/en';
import type { MessageRef } from '@/i18n/messages';
import { LocaleService } from '@/locale/locale.service';
import { languageLabel, skillLabel, toolLabel } from '@/locale/vocabulary';
import type { AbilityCode, Ref } from '@/models/ContentPack';

type Translate = (message: MessageRef) => string;

/** One row in a choice list: a pick control, a name, and the text the row
 *  reveals. A text-only option has no ref and no control. */
interface ChoiceRow {
  target: string;
  kind: string;
  ref: string;
  name: string;
  note: string | null;
  text: string | null;
  /** A metamagic option's point cost; null for every other row. */
  cost: number | null;
}

const CHOICE_TITLES: Record<string, MessageKey> = {
  ability: 'choice.ability',
  skill: 'choice.skill',
  skill_expertise: 'choice.skillExpertise',
  spell: 'choice.spell',
  spellbook: 'choice.spellbook',
  metamagic: 'choice.metamagic',
  tool: 'choice.tool',
  language: 'choice.language',
  origin_feat: 'choice.originFeat',
  invocation: 'choice.invocation',
  feature_option: 'choice.featureOption',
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
  protected readonly locale = inject(LocaleService);
  private readonly t: Translate = (message) => this.locale.t(message);

  features = input.required<FeatureDetail[]>();
  level = input.required<number>();
  /** The character's proficiency bonus, for a choice counted by it. */
  proficiencyBonus = input(2);
  choices = input.required<CharacterFeatureChoice[]>();
  proficientSkills = input<CharacterSkill[]>([]);
  /** The spells a `spell` or `spellbook` choice may name. The page filters
   *  them to this class level, because the pool is content, not prose. */
  spells = input<SpellChoice[]>([]);
  /** The refs in the character's book, for a choice whose pool is the book. */
  bookSpells = input<readonly string[]>([]);
  /** Every installed class's list, for a choice whose pool crosses classes. */
  allSpells = input<SpellChoice[]>([]);
  /** The class's own maximum spell level, the fallback when a choice names no
   *  band. */
  maxSpellLevel = input(9);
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
    if (choice.countBasis === 'proficiency') return Math.max(0, this.proficiencyBonus());
    return expectedCount(choice, this.level());
  }

  choiceTitle(choice: FeatureChoiceDetail): string {
    const key = CHOICE_TITLES[choice.kind];
    if (key !== undefined) return this.locale.t({ key });
    return titleCase(choice.kind);
  }

  isPicked(feature: string, key: string, ref: string, kind: string): boolean {
    return this.picksFor(feature, key).some((pick) => this.matchesPick(pick, kind, ref));
  }

  /** A metamagic pick stores its ref in `valueText`; every other kind has its
   *  own payload field. */
  private matchesPick(pick: CharacterFeatureChoice, kind: string, ref: string): boolean {
    if (kind === 'metamagic') {
      return 'valueText' in pick.payload && pick.payload.valueText === ref;
    }
    return payloadRef(pick) === `${payloadKind(kind)}:${ref}`;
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
      const pick: CharacterFeatureChoice = {
        feature: feature.ref,
        choiceKey: key,
        pickNo: nextPickNo(current),
        payload: payloadFor(kind, ref),
      };
      if (kind === 'ability' && choice.abilityBonus !== undefined && choice.abilityBonus !== null) {
        pick.bonus = choice.abilityBonus;
      }
      next = [...this.choices(), pick];
    } else {
      next = this.choices().filter(
        (pick) =>
          !(
            pick.feature === feature.ref &&
            pick.choiceKey === key &&
            this.matchesPick(pick, kind, ref)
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
        : this.poolRows(choice);
    if (choice.kind !== 'origin_feat') return rows;
    return rows.map((row) =>
      this.excludedFeats().includes(row.ref)
        ? {
            ...row,
            note: this.locale.t({ key: 'creation.featureChoices.alreadyChosen' }),
          }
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
      return this.locale.t({ key: 'creation.featureChoices.noSpells' });
    }
    if (POOL_KINDS.has(choice.kind)) return null;
    return this.locale.t({ key: 'creation.featureChoices.openPool' });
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
   *  cantrip too, which is how Thaumaturge and Magician grant one. A choice
   *  can also draw from the character's own book and narrow the level band. */
  spellPool(choice: FeatureChoiceDetail): SpellChoice[] {
    let pool = choice.pool === 'any_class' ? this.allSpells() : this.spells();
    if (choice.pool === 'spellbook') {
      pool = pool.filter((spell) => this.bookSpells().includes(spell.ref));
    }
    if (choice.kind === 'spellbook') {
      pool = pool.filter((spell) => spell.level > 0);
    }
    const min = choice.minSpellLevel ?? 0;
    const max = choice.maxSpellLevel ?? this.maxSpellLevel();
    return pool.filter((spell) => spell.level >= min && spell.level <= max);
  }

  hasOpenPool(choice: { options: readonly unknown[] }): boolean {
    return choice.options.length === 0;
  }

  private poolRows(choice: FeatureChoiceDetail): ChoiceRow[] {
    if (choice.kind === 'ability') {
      return this.abilityCodes.map((ability) => poolRow('ability', ability, ability));
    }
    if (choice.kind === 'skill_expertise') {
      return this.expertiseSkills().map((entry) =>
        poolRow('skill', entry.skill, entry.skill),
      );
    }
    if (choice.kind === 'spell' || choice.kind === 'spellbook') {
      return this.spellPool(choice).map((spell) => ({
        target: spell.ref,
        kind: choice.kind,
        ref: spell.ref,
        name: spell.name,
        note: this.locale.t({
          key: 'creation.featureChoices.level',
          values: { level: spell.level },
        }),
        text: spell.description,
        cost: null,
      }));
    }
    if (choice.kind === 'skill') return this.contentRows(this.skills(), 'skill');
    if (choice.kind === 'tool') return this.contentRows(this.tools(), 'tool');
    if (choice.kind === 'language') return this.contentRows(this.languages(), 'language');
    if (choice.kind === 'origin_feat') return this.contentRows(this.originFeats(), 'origin_feat');
    if (choice.kind === 'invocation') return this.contentRows(this.invocations(), 'invocation');
    return [];
  }

  /** Skill, tool and language pools name rules vocabulary: the catalogue speaks
   *  for the standard entries and a pack's own entry keeps its name. */
  private contentRows(entries: readonly ContentChoice[], kind: string): ChoiceRow[] {
    return entries.map((entry) => poolRow(kind, entry.ref, this.contentName(kind, entry)));
  }

  private contentName(kind: string, entry: ContentChoice): string {
    if (kind === 'skill') return skillLabel(entry.ref, entry.name, this.t);
    if (kind === 'tool') return toolLabel(entry.ref, entry.name, this.t);
    if (kind === 'language') return languageLabel(entry.ref, entry.name, this.t);
    return entry.name;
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
    cost: option.cost ?? null,
  };
}

function poolRow(kind: string, ref: string, name: string): ChoiceRow {
  return { target: ref, kind, ref, name, note: null, text: null, cost: null };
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
