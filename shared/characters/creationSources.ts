import type {
  Character,
  CharacterClass,
  ClassChoice,
  ClassOptions,
  CreationContent,
  FeatureDetail,
  SpeciesDetail,
  SubclassChoice,
} from '../models/Character';
import type { MessageRef } from '../i18n/messages';
import { proficiencyBonusFor } from './derive';
import type { FeatureScope } from './featureChoices';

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

export function totalLevel(character: Character): number {
  return character.classes.reduce((sum, entry) => sum + entry.level, 0);
}

/** The class's and its chosen subclass's features up to the class level. */
export function classTextFor(sources: CreationSources, entry: CharacterClass): FeatureDetail[] {
  const choice = classChoiceFor(sources, entry.class);
  if (choice === undefined) return [];
  const subclass = subclassChoiceFor(sources, entry);
  return ownedAt([...(choice.features ?? []), ...(subclass?.features ?? [])], entry.level);
}

/** The class text plus the child features of the options the player chose. */
export function featuresForClass(
  sources: CreationSources,
  character: Character,
  entry: CharacterClass
): FeatureDetail[] {
  return withChosenOptions(classTextFor(sources, entry), pickedOptions(character));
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
      description: feat.description ?? '',
      level: null,
      grantedSpells: [],
      choices: feat.choices,
    });
  }
  return result;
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
