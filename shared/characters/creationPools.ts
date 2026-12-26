import type {
  Character,
  CharacterClass,
  CharacterOriginFeat,
  ClassChoice,
  ContentChoice,
  FeatureDetail,
  SpeciesDetail,
  SpellChoice,
} from '../models/Character';
import type { Ref } from '../models/ContentPack';
import { ATTUNEMENT_CAP } from './creationEquipment';
import {
  backgroundDetail,
  classChoiceFor,
  classTextFor,
  featFeatures,
  featureScopes,
  featuresForClass,
  originFeatRefs,
  spellOptionsFor,
  subclassChoiceFor,
  totalLevel,
  type CreationSources,
  type Translate,
} from './creationSources';
import type { ChoiceInputs } from './creationFeatureChoices';
import { proficiencyBonusFor } from './derive';
import { featureChoiceProjections } from './featureChoices';
import { classPrereqText } from './multiclass';
import { originFeatPool } from './originFeats';
import { ownedFeatRefs, repeatableFeatRefs } from './ownedFeats';
import { buildSpellPlan, spellbookPicks, type SpellPlan } from './spells';

export function canAddClass(sources: CreationSources, character: Character): boolean {
  return character.classes.length < sources.classes.length && totalLevel(character) < 20;
}

/** The classes a row may offer: every class no other row has chosen. */
export function availableClasses(
  sources: CreationSources,
  character: Character,
  index: number
): ClassChoice[] {
  const chosen = new Set(
    character.classes.filter((_, at) => at !== index).map((entry) => entry.class)
  );
  return sources.classes.filter((entry) => !chosen.has(entry.ref));
}

/** Shown once a second class makes the gate relevant. */
export function prerequisiteHint(
  sources: CreationSources,
  character: Character,
  entry: CharacterClass,
  t: Translate
): string | null {
  if (character.classes.length < 2) return null;
  const choice = classChoiceFor(sources, entry.class);
  if (choice === undefined || choice.multiclassPrereqs.length === 0) return null;
  const requirement = classPrereqText(choice, t);
  return t({ key: 'creation.multiclassRequires', values: { requirement } });
}

/** A class with no cantrips, slots or granted spells at this level has no spell
 *  choices. A subclass can be what casts, or grant spells outright. */
export function showsSpells(sources: CreationSources, entry: CharacterClass): boolean {
  const plan = planFor(sources, entry);
  if (plan === null) return false;
  if (plan.cantripCap > 0 || plan.maxSpellLevel > 0) return true;
  const granted = subclassChoiceFor(sources, entry)?.grantedSpells ?? [];
  return granted.some((spell) => spell.grantLevel === null || spell.grantLevel <= entry.level);
}

/** The class's own maximum spell level, for a choice that names no band. */
export function maxSpellLevelFor(sources: CreationSources, entry: CharacterClass): number {
  return planFor(sources, entry)?.maxSpellLevel ?? 0;
}

/** The spells a class feature choice may name: any at or below the class's
 *  highest slot, or the highest a feature's choice asks for. */
export function featureSpellOptions(
  sources: CreationSources,
  character: Character,
  entry: CharacterClass
): SpellChoice[] {
  const plan = planFor(sources, entry);
  if (plan === null) return [];
  const extra = featuresForClass(sources, character, entry)
    .filter((feature) => feature.level === null || feature.level <= entry.level)
    .flatMap((feature) => feature.choices ?? [])
    .reduce((max, choice) => Math.max(max, choice.maxSpellLevel ?? 0), 0);
  const highest = Math.max(plan.maxSpellLevel, extra);
  return spellOptionsFor(sources, entry).spells.filter((spell) => spell.level <= highest);
}

/** Every installed class's list, once each, for a choice that crosses classes. */
export function allClassSpells(sources: CreationSources): SpellChoice[] {
  const byRef = new Map<string, SpellChoice>();
  for (const choice of sources.classes) {
    for (const spell of sources.classOptions[choice.ref]?.spells ?? []) {
      const known = byRef.get(spell.ref) ?? { ...spell, classes: [] };
      known.classes = [...(known.classes ?? []), choice.ref];
      byRef.set(spell.ref, known);
    }
  }
  return [...byRef.values()];
}

/** The book the class's picks declare. */
export function bookSpellsFor(
  sources: CreationSources,
  character: Character,
  entry: CharacterClass
): string[] {
  return spellbookPicks(character.featureChoices, featuresForClass(sources, character, entry));
}

/** Species traits plus the chosen variant's traits. */
export function speciesFeatures(sources: CreationSources, character: Character): FeatureDetail[] {
  return speciesTraits(sources.speciesDetail, character.variant);
}

export function speciesTraits(
  species: SpeciesDetail | null | undefined,
  variantRef: Ref | null | undefined
): FeatureDetail[] {
  if (species === null || species === undefined) return [];
  const variant = species.variants.find((entry) => entry.ref === variantRef);
  return [...species.features, ...(variant?.features ?? [])];
}

/** An empty background pool means "an Origin feat of your choice". A feat the
 *  species already gave is not offered again. */
export function offeredOriginFeats(
  sources: CreationSources,
  character: Character
): ContentChoice[] {
  const background = sources.content.backgrounds.find(
    (entry) => entry.ref === character.background
  );
  const taken = new Set(takenOnce(sources, character, 'species'));
  const current = character.originFeats.find((entry) => entry.origin === 'background')?.feat;
  return originFeatPool(background, sources.content.originFeats).filter(
    (feat) => !taken.has(feat.ref) || feat.ref === current
  );
}

/** The feats of one origin that cannot be taken a second time. */
function takenOnce(
  sources: CreationSources,
  character: Character,
  origin: CharacterOriginFeat['origin']
): string[] {
  const repeatable = repeatableFeatRefs(sources.content.feats ?? []);
  return originFeatRefs(character, origin).filter((ref) => !repeatable.has(ref));
}

/** Skills and tools a feature choice owns, so the details step does not call
 *  them unoffered. Expertise raises a skill the character already has, so it
 *  owns nothing and must not free a place in the class's own choice. */
/** The most magic items any feature of the character allows. */
export function attunementCap(sources: CreationSources, character: Character): number {
  const allowed = featureScopes(sources, character).map(
    (scope) => scope.feature.attunementMax ?? ATTUNEMENT_CAP
  );
  return Math.max(ATTUNEMENT_CAP, ...allowed);
}

export function ownedProficiencies(
  sources: CreationSources,
  character: Character
): { skills: string[]; tools: string[] } {
  const projected = featureChoiceProjections(
    character.featureChoices,
    featureScopes(sources, character).map((scope) => scope.feature)
  );
  // Each Expertise pick also lists its skill once among the skills. Take that
  // one off, so a skill another feature chose too stays owned.
  const owned = [...projected.skills];
  for (const skill of projected.expertise) {
    const at = owned.indexOf(skill);
    if (at >= 0) owned.splice(at, 1);
  }
  return { skills: owned, tools: projected.tools };
}

/** What one class's feature choices are picked from. */
export function classFeatureChoices(
  sources: CreationSources,
  character: Character,
  entry: CharacterClass
): ChoiceInputs {
  const features = featuresForClass(sources, character, entry);
  const allSpells = allClassSpells(sources);
  const known = character.cantrips.filter((row) => row.class === entry.class);
  return {
    ...openChoices(sources, character),
    features,
    level: entry.level,
    spells: featureSpellOptions(sources, character, entry),
    bookSpells: bookSpellsFor(sources, character, entry),
    allSpells,
    maxSpellLevel: maxSpellLevelFor(sources, entry),
    excludedFeats: featsHeldOutside(sources, character, features),
    invocations: sources.classOptions[entry.class]?.invocations ?? [],
    invocationChoices: classTextFor(sources, entry)
      .flatMap((feature) => feature.choices ?? [])
      .filter((choice) => choice.invocation !== undefined),
    knownCantrips: allSpells.filter((spell) => known.some((row) => row.spell === spell.ref)),
    preparedSpells: preparedSpellRefs(sources, character),
  };
}

/** The feats that cannot be taken a second time and that something other than
 *  these features gave. */
function featsHeldOutside(
  sources: CreationSources,
  character: Character,
  features: readonly FeatureDetail[]
): string[] {
  const own = new Set(features.map((feature) => feature.ref));
  const picks = character.featureChoices.filter((pick) => own.has(pick.feature));
  const given = new Set(picks.flatMap((pick) => ('feat' in pick.payload ? [pick.payload.feat] : [])));
  const repeatable = repeatableFeatRefs(sources.content.feats ?? []);
  return [...ownedFeatRefs(character)].filter((ref) => !given.has(ref) && !repeatable.has(ref));
}

/** Every spell the character has prepared, wherever it comes from. */
function preparedSpellRefs(sources: CreationSources, character: Character): string[] {
  const granted = featureScopes(sources, character).flatMap(({ feature, level }) =>
    feature.grantedSpells
      .filter((grant) => grant.grantLevel === null || grant.grantLevel <= level)
      .map((grant) => grant.spell)
  );
  const feats = new Set(featFeatures(sources, character).map((feat) => feat.ref));
  const fromFeats = character.featureChoices.flatMap((pick) => {
    if (!feats.has(pick.feature) || !('spell' in pick.payload)) return [];
    return [pick.payload.spell];
  });
  return [
    ...character.cantrips.map((row) => row.spell),
    ...character.spells.filter((row) => row.prepared).map((row) => row.spell),
    ...character.grantedSpells.map((row) => row.spell),
    ...granted,
    ...fromFeats,
  ];
}

export function featFeatureChoices(sources: CreationSources, character: Character): ChoiceInputs {
  const spells = allClassSpells(sources);
  return {
    ...openChoices(sources, character),
    features: featFeatures(sources, character),
    spells,
    allSpells: spells,
  };
}

export function speciesFeatureChoices(
  sources: CreationSources,
  character: Character
): ChoiceInputs {
  return {
    ...openChoices(sources, character),
    features: speciesFeatures(sources, character),
    excludedFeats: takenOnce(sources, character, 'background'),
  };
}

export function backgroundFeatureChoices(
  sources: CreationSources,
  character: Character
): ChoiceInputs {
  return {
    ...openChoices(sources, character),
    features: backgroundDetail(sources, character)?.features ?? [],
    excludedFeats: takenOnce(sources, character, 'species'),
  };
}

/** What every scope shares: the total level and the installed pools. */
function openChoices(sources: CreationSources, character: Character): ChoiceInputs {
  const level = totalLevel(character);
  return {
    features: [],
    level,
    proficiencyBonus: proficiencyBonusFor(level),
    choices: character.featureChoices,
    proficientSkills: character.skills,
    heldTools: character.tools,
    heldLanguages: character.languages,
    spells: [],
    bookSpells: [],
    allSpells: [],
    maxSpellLevel: 9,
    skills: sources.content.skills,
    tools: sources.content.tools,
    languages: sources.content.languages,
    originFeats: sources.content.originFeats,
    excludedFeats: [],
    heldFeats: [...ownedFeatRefs(character)],
    invocations: [],
    invocationChoices: [],
    knownCantrips: [],
    preparedSpells: [],
  };
}

function planFor(sources: CreationSources, entry: CharacterClass): SpellPlan | null {
  const choice = classChoiceFor(sources, entry.class);
  if (choice === undefined) return null;
  return buildSpellPlan(choice, entry.level, subclassChoiceFor(sources, entry));
}
