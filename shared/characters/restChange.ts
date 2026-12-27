import type {
  Character,
  CharacterClass,
  CharacterFeatureChoice,
  CharacterGrantPick,
  ClassChoice,
  ClassOptions,
  FeatureDetail,
  SpellChoice,
  SubclassChoice,
} from '../models/Character';
import type { Ref } from '../models/ContentPack';
import { changeableChoices } from './changeableChoices';
import { REST_MOMENTS, changesAt, type ChangeCount, type RestMoment } from './choiceChange';
import type { ChoiceInputs } from './creationFeatureChoices';
import type { GrantInputs } from './creationGrants';
import {
  backgroundFeatureChoices,
  bookSpellsFor,
  classFeatureChoices,
  featFeatureChoices,
  speciesFeatureChoices,
  speciesFeatures,
} from './creationPools';
import {
  classChoiceFor,
  emptyClassOptions,
  featuresForClass,
  type Translate,
} from './creationSources';
import { projectChoices } from './creationSync';
import { slotKey, type GrantSelection } from './grants';
import { levelUpSpells } from './levelUp';
import type { LevelUpContext } from './levelUpView';
import {
  lockedSpells,
  optionsWithSubclassSpells,
  withPickedGrants,
  withPreparedPool,
  type SpellChanges,
  type SpellSelection,
} from './spells';

/** What a character may change when a rest ends: prepared spells and cantrips,
 *  weapon masteries, the picks whose feature says so and a lineage's cantrip.
 *  Each rule is the content's own; this module only applies it. */

/** One class's spells, as the spell step reads them. */
export interface CasterChange {
  classChoice: ClassChoice;
  level: number;
  subclass: SubclassChoice | undefined;
  options: ClassOptions;
  /** The refs the class's spellbook picks name. */
  book: Ref[];
  /** What the player cannot take away. */
  kept: Ref[];
  hints: string[];
}

export interface MasteryChange {
  inputs: GrantInputs;
  hint: string;
}

/** A cantrip a trait lets the player trade for another of a class's list. */
export interface CantripSwap {
  feature: Ref;
  name: string;
  spell: Ref;
  options: SpellChoice[];
}

export interface RestChangeView {
  /** The rests that change something, for a choice between the two. */
  moments: RestMoment[];
  /** The character's classes that change spells on this rest. */
  casters: { ref: Ref; label: string }[];
  caster: CasterChange | null;
  masteries: MasteryChange[];
  choices: ChoiceInputs[];
  swaps: CantripSwap[];
  /** Something is different from what is stored. */
  changed: boolean;
  /** Every pick given up has another in its place. */
  complete: boolean;
}

export function restChangeView(
  context: LevelUpContext,
  draft: Character,
  moment: RestMoment,
  classRef: Ref,
  t: Translate,
): RestChangeView {
  const casters = casterEntries(context, moment);
  const entry = casters.find((row) => row.class === classRef) ?? casters.at(0);
  let caster: CasterChange | null = null;
  if (entry !== undefined) caster = casterChange(context, draft, moment, entry, t);
  return {
    moments: REST_MOMENTS.filter((one) => hasChanges(context, one)),
    casters: casters.map((row) => ({ ref: row.class, label: className(context, row.class) })),
    caster,
    masteries: masteryChanges(context, draft, moment, t),
    choices: restChoices(context, draft, moment),
    swaps: cantripSwaps(context, draft, moment),
    changed: isChanged(context.character, draft),
    complete: isComplete(context.character, draft),
  };
}

function hasChanges(context: LevelUpContext, moment: RestMoment): boolean {
  const { character } = context;
  return (
    casterEntries(context, moment).length > 0 ||
    character.classes.some((entry) => masteryCount(context, entry, moment) !== 'none') ||
    restChoices(context, character, moment).length > 0 ||
    cantripSwaps(context, character, moment).length > 0
  );
}

function className(context: LevelUpContext, ref: Ref): string {
  return classChoiceFor(context.sources, ref)?.name ?? ref;
}

// ---- spells ----

function casterEntries(context: LevelUpContext, moment: RestMoment): CharacterClass[] {
  return context.character.classes.filter((entry) => {
    const changes = spellChanges(context, entry, moment);
    return changes.prepared !== 'none' || changes.cantrips !== 'none';
  });
}

/** The class's own rule, or the one of a feature it has (Memorize Spell). */
function spellChanges(
  context: LevelUpContext,
  entry: CharacterClass,
  moment: RestMoment,
): SpellChanges {
  const choice = classChoiceFor(context.sources, entry.class);
  const features = featuresForClass(context.sources, context.character, entry).filter(
    (feature) => feature.level === null || feature.level <= entry.level,
  );
  const prepared = [
    choice?.preparedChange,
    ...features.map((feature) => feature.preparedChange),
  ].map((rule) => changesAt(rule, moment));
  return {
    prepared: mostOf(prepared),
    cantrips: changesAt(choice?.cantripChange, moment),
  };
}

function mostOf(counts: readonly ChangeCount[]): ChangeCount {
  if (counts.includes('any')) return 'any';
  if (counts.includes('one')) return 'one';
  return 'none';
}

function casterChange(
  context: LevelUpContext,
  draft: Character,
  moment: RestMoment,
  entry: CharacterClass,
  t: Translate,
): CasterChange | null {
  const { character, sources } = context;
  const classChoice = classChoiceFor(sources, entry.class);
  if (classChoice === undefined) return null;
  const chosen = classChoice.subclasses.find((choice) => choice.ref === entry.subclass);
  const subclass = chosen && withPickedGrants(chosen, draft.featureChoices);
  const changes = spellChanges(context, entry, moment);
  const { replacedSpells, replacedCantrips } = levelUpSpells(character, entry.class, draft);
  return {
    classChoice,
    level: entry.level,
    subclass,
    options: withPreparedPool(
      optionsWithSubclassSpells(sources.classOptions[entry.class] ?? emptyClassOptions(), subclass),
      entry.level,
      (ref) => sources.classOptions[ref],
    ),
    book: bookSpellsFor(sources, draft, entry),
    kept: lockedSpells(character, entry.class, changes, {
      cantrips: replacedCantrips,
      prepared: replacedSpells,
    }),
    hints: spellHints(changes, moment, classChoice.name, t),
  };
}

function spellHints(
  changes: SpellChanges,
  moment: RestMoment,
  name: string,
  t: Translate,
): string[] {
  const values = { class: name };
  const hints: string[] = [];
  if (changes.prepared === 'any') hints.push(t({ key: 'restChange.preparedAny', values }));
  if (changes.prepared === 'one') {
    if (moment === 'short_rest') hints.push(t({ key: 'restChange.preparedShort', values }));
    else hints.push(t({ key: 'restChange.preparedOne', values }));
  }
  if (changes.cantrips === 'one') hints.push(t({ key: 'restChange.cantripOne', values }));
  return hints;
}

// ---- weapon masteries ----

function masteryCount(
  context: LevelUpContext,
  entry: CharacterClass,
  moment: RestMoment,
): ChangeCount {
  const held = context.character.grantPicks.some((pick) => isMastery(pick, entry.class));
  if (!held) return 'none';
  const rules = classChoiceFor(context.sources, entry.class)?.grantChanges ?? [];
  const rule = rules.find((one) => one.kind === 'weapon_mastery');
  return changesAt(rule?.change, moment);
}

function isMastery(pick: CharacterGrantPick, classRef: Ref): boolean {
  return pick.kind === 'weapon_mastery' && pick.class === classRef;
}

function masteryChanges(
  context: LevelUpContext,
  draft: Character,
  moment: RestMoment,
  t: Translate,
): MasteryChange[] {
  const { character, sources } = context;
  return character.classes.flatMap((entry) => {
    const count = masteryCount(context, entry, moment);
    const choice = classChoiceFor(sources, entry.class);
    if (count === 'none' || choice === undefined) return [];
    const slots = choice.grantSlots.filter((slot) => slot.kind === 'weapon_mastery');
    const stored = character.grantPicks.filter((pick) => isMastery(pick, entry.class));
    const isKept = (pick: CharacterGrantPick) =>
      draft.grantPicks.some((row) => slotKey(row) === slotKey(pick) && row.item === pick.item);
    let locked: string[] = [];
    if (count === 'one' && !stored.every(isKept)) locked = stored.filter(isKept).map(slotKey);
    return [
      {
        inputs: {
          classChoice: { ...choice, grantSlots: slots },
          level: entry.level,
          options: sources.classOptions[entry.class] ?? emptyClassOptions(),
          picks: draft.grantPicks,
          asiBonuses: draft.asiBonuses,
          locked,
        },
        hint: masteryHint(count, choice.name, t),
      },
    ];
  });
}

function masteryHint(count: ChangeCount, name: string, t: Translate): string {
  const values = { class: name };
  if (count === 'one') return t({ key: 'restChange.masteryOne', values });
  return t({ key: 'restChange.masteryAny', values });
}

// ---- feature picks and traded cantrips ----

function restChoices(
  context: LevelUpContext,
  draft: Character,
  moment: RestMoment,
): ChoiceInputs[] {
  const { character, sources } = context;
  return [
    ...draft.classes.map((entry) => classFeatureChoices(sources, draft, entry)),
    featFeatureChoices(sources, draft),
    speciesFeatureChoices(sources, draft),
    backgroundFeatureChoices(sources, draft),
  ]
    .map((inputs) => changeableChoices(inputs, character, moment))
    .filter((inputs) => inputs.features.length > 0);
}

/** "Whenever you finish a Long Rest, you can replace that cantrip with a
 *  different cantrip from the Wizard spell list." */
function cantripSwaps(
  context: LevelUpContext,
  draft: Character,
  moment: RestMoment,
): CantripSwap[] {
  if (moment !== 'long_rest') return [];
  const { sources } = context;
  return speciesFeatures(sources, draft).flatMap((feature) => {
    const grant = tradedGrant(feature);
    if (grant?.swapClass === undefined) return [];
    const list = sources.classOptions[grant.swapClass]?.spells ?? [];
    const swapped = draft.grantedSpells.find((entry) => entry.feature === feature.ref);
    return [
      {
        feature: feature.ref,
        name: feature.name,
        spell: swapped?.spell ?? grant.spell,
        options: list.filter((spell) => spell.level === 0),
      },
    ];
  });
}

function tradedGrant(feature: FeatureDetail) {
  return feature.grantedSpells.find(
    (entry) => entry.replaceable && entry.swapClass !== undefined,
  );
}

/** The classes whose lists the traded cantrips come from. */
export function swapListClasses(context: LevelUpContext): Ref[] {
  return speciesFeatures(context.sources, context.character).flatMap(
    (feature) => tradedGrant(feature)?.swapClass ?? [],
  );
}

// ---- the draft ----

export function draftWithSpells(draft: Character, picked: SpellSelection): Character {
  return { ...draft, ...picked };
}

export function draftWithGrants(draft: Character, { grantPicks }: GrantSelection): Character {
  return { ...draft, grantPicks };
}

export function draftWithChoices(
  context: LevelUpContext,
  draft: Character,
  featureChoices: CharacterFeatureChoice[],
): Character {
  return projectChoices({ ...draft, featureChoices }, draft.featureChoices, context.sources);
}

/** The trait's own cantrip needs no row: it is what the trait gives. */
export function draftWithSwap(
  context: LevelUpContext,
  draft: Character,
  feature: Ref,
  spell: Ref,
): Character {
  const others = draft.grantedSpells.filter((entry) => entry.feature !== feature);
  const own = speciesFeatures(context.sources, draft).find((entry) => entry.ref === feature);
  if (own !== undefined && tradedGrant(own)?.spell === spell) {
    return { ...draft, grantedSpells: others };
  }
  return { ...draft, grantedSpells: [...others, { feature, spell }] };
}

function isChanged(stored: Character, draft: Character): boolean {
  return (
    stored.classes.some((entry) => spellsDiffer(stored, entry.class, draft)) ||
    differ(stored.grantPicks.map(grantText), draft.grantPicks.map(grantText)) ||
    differ(stored.featureChoices.map(pickText), draft.featureChoices.map(pickText)) ||
    differ(stored.grantedSpells.map(swapText), draft.grantedSpells.map(swapText))
  );
}

const grantText = (pick: CharacterGrantPick) => `${slotKey(pick)}|${pick.item}|${pick.feat}`;
const pickText = (pick: CharacterFeatureChoice) =>
  `${pick.feature}|${pick.choiceKey}|${JSON.stringify(pick.payload)}`;
const swapText = (entry: Character['grantedSpells'][number]) => `${entry.feature}|${entry.spell}`;

function differ(left: readonly string[], right: readonly string[]): boolean {
  return left.length !== right.length || left.some((text) => !right.includes(text));
}

function spellsDiffer(stored: Character, classRef: Ref, draft: Character): boolean {
  const changes = levelUpSpells(stored, classRef, draft);
  return Object.values(changes).some((refs) => refs.length > 0);
}

/** A pick given up is replaced, never only dropped. */
function isComplete(stored: Character, draft: Character): boolean {
  return (
    draft.featureChoices.length >= stored.featureChoices.length &&
    draft.grantPicks.length >= stored.grantPicks.length
  );
}

/** The character to store. A spell that is no longer prepared stays in the
 *  spellbook it was copied into. */
export function applyRestChange(stored: Character, draft: Character): Character {
  const inBook = stored.spells.filter(
    (row) =>
      row.inSpellbook &&
      !draft.spells.some((entry) => entry.class === row.class && entry.spell === row.spell),
  );
  return {
    ...draft,
    spells: [...draft.spells, ...inBook.map((row) => ({ ...row, prepared: false }))],
  };
}
