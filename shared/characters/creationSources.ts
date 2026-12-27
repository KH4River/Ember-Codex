import type {
  CharacterOriginFeat,
  BackgroundDetail,
  Character,
  CharacterClass,
  ClassChoice,
  ClassOptions,
  CreationContent,
  FeatChoice,
  FeatureChoiceDetail,
  FeatureDetail,
  ProficiencyPlan,
  SpeciesDetail,
  SpellChoice,
  SubclassChoice,
} from '../models/Character';
import type { Ref } from '../models/ContentPack';
import type { MessageRef } from '../i18n/messages';
import { visibleClassFeatures } from './creationReplacement';
import { proficiencyBonusFor } from './derive';
import { timesOver, withOpenedChoices } from './invocationChoices';
import { timesFeatTaken } from './ownedFeats';
import type { FeatureScope } from './featureChoices';
import { buildProficiencyPlanFor } from './proficiencies';
import { plainProse } from './prose';
import { optionsWithSubclassSpells, withPickedGrants, withPreparedPool } from './spells';

export type Translate = (message: MessageRef) => string;

/** What is installed and loaded for the character being built. */
export interface CreationSources {
  classes: readonly ClassChoice[];
  content: CreationContent;
  classOptions: Readonly<Record<string, ClassOptions>>;
  speciesDetail: SpeciesDetail | null;
}

export interface CreationContext extends CreationSources {
  /** A stored character being edited keeps its hit points. */
  isNew: boolean;
}

export function emptyContent(): CreationContent {
  return {
    skills: [],
    tools: [],
    items: [],
    conditions: [],
    languages: [],
    backgrounds: [],
    originFeats: [],
    feats: [],
    startingEquipment: [],
  };
}

export function emptyClassOptions(): ClassOptions {
  return { feats: [], spells: [], weapons: [], invocations: [] };
}

export function classChoiceFor(sources: CreationSources, ref: string): ClassChoice | undefined {
  return sources.classes.find((entry) => entry.ref === ref);
}

export function subclassChoiceFor(
  sources: CreationSources,
  entry: CharacterClass
): SubclassChoice | undefined {
  if (entry.subclass === null) return undefined;
  return classChoiceFor(sources, entry.class)?.subclasses.find(
    (choice) => choice.ref === entry.subclass
  );
}

/** The chosen subclass as the spell step reads it. */
export function spellSubclassFor(
  sources: CreationSources,
  character: Character,
  entry: CharacterClass
): SubclassChoice | undefined {
  const subclass = subclassChoiceFor(sources, entry);
  if (subclass === undefined) return undefined;
  return withPickedGrants(subclass, character.featureChoices);
}

export function backgroundDetail(
  sources: CreationSources,
  character: Character
): BackgroundDetail | undefined {
  return sources.content.backgrounds.find((entry) => entry.ref === character.background);
}

export function originFeatRefs(
  character: Character,
  origin: CharacterOriginFeat['origin']
): string[] {
  return character.originFeats.filter((entry) => entry.origin === origin).map((entry) => entry.feat);
}

export function totalLevel(character: Character): number {
  return character.classes.reduce((sum, entry) => sum + entry.level, 0);
}

export function chosenSubclasses(sources: CreationSources, character: Character): SubclassChoice[] {
  return character.classes
    .map((entry) => subclassChoiceFor(sources, entry))
    .filter((choice): choice is SubclassChoice => choice !== undefined);
}

export function proficiencyPlanFor(
  sources: CreationSources,
  character: Character
): ProficiencyPlan {
  const background = sources.content.backgrounds.find(
    (entry) => entry.ref === character.background
  );
  const classes = character.classes
    .map((entry) => classChoiceFor(sources, entry.class))
    .filter((choice): choice is ClassChoice => choice !== undefined);
  return buildProficiencyPlanFor(background, classes, chosenSubclasses(sources, character));
}

/** The class list, the subclass's, and the lists its prepared pool opens. */
export function spellOptionsFor(sources: CreationSources, entry: CharacterClass): ClassOptions {
  const options = optionsWithSubclassSpells(
    sources.classOptions[entry.class] ?? emptyClassOptions(),
    subclassChoiceFor(sources, entry)
  );
  return withPreparedPool(options, entry.level, (ref) => sources.classOptions[ref]);
}

/** The class's and its chosen subclass's features up to the class level. */
export function classTextFor(sources: CreationSources, entry: CharacterClass): FeatureDetail[] {
  const choice = classChoiceFor(sources, entry.class);
  if (choice === undefined) return [];
  const subclass = subclassChoiceFor(sources, entry);
  return ownedAt(visibleClassFeatures(choice, subclass ?? null, entry.level), entry.level);
}

/** The class text plus the child features of the options the player chose, with
 *  the picks the chosen invocations open. */
export function featuresForClass(
  sources: CreationSources,
  character: Character,
  entry: CharacterClass
): FeatureDetail[] {
  return withChosenOptions(classTextFor(sources, entry), pickedOptions(character)).map((feature) =>
    withOpenedChoices(feature, character.featureChoices)
  );
}

/** The installed feat definitions for every feat the character owns and that
 *  opens a pick. The picker treats one as a feature whose choices are the
 *  feat's own. */
export function featFeatures(sources: CreationSources, character: Character): FeatureDetail[] {
  const refs = new Set<string>();
  for (const entry of character.originFeats) refs.add(entry.feat);
  for (const entry of character.epicBoons) refs.add(entry.feat);
  for (const entry of character.grantPicks) {
    if (entry.feat !== null) refs.add(entry.feat);
  }
  for (const pick of character.featureChoices) {
    if ('feat' in pick.payload) refs.add(pick.payload.feat);
  }
  const feats = sources.content.feats ?? [];
  const result: FeatureDetail[] = [];
  for (const ref of refs) {
    const feat = feats.find((entry) => entry.ref === ref);
    if (feat === undefined || (feat.choices ?? []).length === 0) continue;
    result.push({
      ref: feat.ref,
      name: feat.name,
      description: plainProse(feat.description ?? ''),
      level: null,
      grantedSpells: [],
      choices: featChoices(character, feat),
    });
  }
  return result;
}

/** A feat taken twice opens each of its choices twice. */
function featChoices(character: Character, feat: FeatChoice): FeatureChoiceDetail[] {
  const choices = feat.choices ?? [];
  if (feat.repeatable !== true) return choices;
  const times = timesFeatTaken(character, feat.ref);
  return choices.map((choice) => timesOver(choice, times));
}

/** Features whose choices the character must answer. A class feature's scope is
 *  its class level; a species, background or feat feature uses the total. */
export function featureScopes(sources: CreationSources, character: Character): FeatureScope[] {
  const level = totalLevel(character);
  const proficiencyBonus = proficiencyBonusFor(level);
  const picked = pickedOptions(character);
  const scopes: FeatureScope[] = [];
  for (const entry of character.classes) {
    for (const feature of featuresForClass(sources, character, entry)) {
      scopes.push({ feature, level: entry.level, classRef: entry.class, proficiencyBonus });
    }
  }
  const species = withChosenOptions(ownedAt(speciesTraits(sources, character), level), picked);
  const background = sources.content.backgrounds.find(
    (entry) => entry.ref === character.background
  );
  const fromBackground = withChosenOptions(ownedAt(background?.features ?? [], level), picked);
  for (const feature of [...species, ...fromBackground, ...featFeatures(sources, character)]) {
    scopes.push({ feature, level, classRef: null, proficiencyBonus });
  }
  return scopes;
}

/** The classes whose spell lists these choices are picked from. */
export function spellListClasses(
  choices: readonly FeatureChoiceDetail[],
  classes: readonly ClassChoice[]
): Ref[] {
  const refs = new Set<Ref>();
  for (const choice of choices) {
    if (choice.pool === 'any_class') classes.forEach((entry) => refs.add(entry.ref));
    if (choice.spellClass !== undefined) refs.add(choice.spellClass);
    for (const ref of choice.spellClasses ?? []) refs.add(ref);
  }
  return [...refs].filter((ref) => classes.some((entry) => entry.ref === ref));
}

/** The species traits and the chosen variant's, once they have arrived. */
function speciesTraits(sources: CreationSources, character: Character): FeatureDetail[] {
  const species = sources.speciesDetail;
  if (species === null || species.ref !== character.species) return [];
  const variant = species.variants.find((entry) => entry.ref === character.variant);
  return [...species.features, ...(variant?.features ?? [])];
}

function ownedAt(features: readonly FeatureDetail[], level: number): FeatureDetail[] {
  return features.filter((feature) => feature.level === null || feature.level <= level);
}

function withChosenOptions(
  features: FeatureDetail[],
  picked: ReadonlySet<string>
): FeatureDetail[] {
  return [...features, ...chosenOptions(features, picked)];
}

/** The child features of the `feature_option` picks a character made, in the
 *  order the parents declare them. A child keeps its parent's owner. */
function chosenOptions(
  features: readonly FeatureDetail[],
  picked: ReadonlySet<string>
): FeatureDetail[] {
  const children: FeatureDetail[] = [];
  for (const feature of features) {
    for (const option of feature.options ?? []) {
      if (!picked.has(option.ref)) continue;
      children.push(option, ...chosenOptions([option], picked));
    }
  }
  return children;
}

function pickedOptions(character: Character): Set<string> {
  const picked = new Set<string>();
  for (const choice of character.featureChoices) {
    if ('feature' in choice.payload) picked.add(choice.payload.feature);
  }
  return picked;
}
