import type {
  Character,
  CharacterCantrip,
  CharacterFeatureChoice,
  CharacterLanguage,
  CharacterOriginFeat,
  CharacterSkill,
  CharacterSpell,
  CharacterTool,
} from '../models/Character';
import {
  chosenSubclasses,
  classChoiceFor,
  featureScopes,
  featuresForClass,
  proficiencyPlanFor,
  subclassChoiceFor,
  type CreationContext,
  type CreationSources,
} from './creationSources';
import { applyClassSavingThrows, derivedHpMaxForClasses } from './derive';
import { creationHpBonus, hpWithBonus } from './hpBonus';
import {
  featureChoiceProjections,
  syncFeatureChoices,
  type FeatureScope,
  type FeatureSpellPick,
} from './featureChoices';
import { buildGrantPlan, syncGrants } from './grants';
import { repeatableFeatRefs } from './ownedFeats';
import { syncProficiencies } from './proficiencies';
import {
  buildSpellPlan,
  optionsWithSubclassSpells,
  withPreparedPool,
  projectSpellPicks,
  spellbookPicks,
  syncSpells,
  type SpellPickGrant,
} from './spells';

/** A class, species or background change rewrites saving throws, choices,
 *  grants, spells and proficiencies together, because each reads from the
 *  others. Picks go first: the proficiencies treat a feature choice's skill as
 *  owned, so a dropped pick must be gone before they sync. */
export function syncAll(character: Character, sources: CreationSources): Character {
  const contentReady =
    sources.classes.length > 0 &&
    (character.species === '' || sources.speciesDetail?.ref === character.species);
  // Grants go before the picks: a feat in a slot that closed opens nothing.
  let next = withSyncedGrants(character, sources);
  if (contentReady) {
    const scopes = featureScopes(sources, next);
    next = { ...next, featureChoices: syncFeatureChoices(next.featureChoices, scopes).choices };
  }
  next = withClassSavingThrows(next, sources);
  next = withSyncedProficiencies(next, sources);
  next = withSyncedSpells(next, sources);
  return projectChoices(next, character.featureChoices, sources);
}

/** A feature choice also writes the projection the sheet reads. The choice row
 *  remains the source of truth for which feature granted it. `previous` is the
 *  pick list the character had before this change, so what a gone pick gave
 *  goes with it. */
export function projectChoices(
  character: Character,
  previous: readonly CharacterFeatureChoice[],
  sources: CreationSources
): Character {
  const before = projectionsOf({ ...character, featureChoices: [...previous] }, sources);
  const scopes = featureScopes(sources, character);
  const after = projectionsOf(character, sources);

  const feats = gone(before.originFeats, after.originFeats);
  const held = featsHeldElsewhere(character);
  const kept = character.featureChoices.filter(
    (pick) =>
      (!feats.has(pick.feature) || held.has(pick.feature)) && !isPastItsFeat(pick, scopes, sources)
  );
  if (kept.length < character.featureChoices.length) {
    return projectChoices({ ...character, featureChoices: kept }, previous, sources);
  }

  const plan = proficiencyPlanFor(sources, character);
  const skills = gone(withoutExpertise(before), after.skills);
  const tools = gone(before.tools, after.tools);
  for (const granted of plan.grantedSkills) skills.delete(granted.ref);
  for (const granted of plan.grantedTools) tools.delete(granted.ref);
  const languages = gone(before.languages, after.languages);
  const invocations = gone(before.invocations, after.invocations);

  return {
    ...character,
    skills: mergeSkills(
      character.skills.filter((entry) => !skills.has(entry.skill)),
      after.skills,
      after.expertise,
      before.expertise
    ),
    tools: mergeTools(
      character.tools.filter((entry) => !tools.has(entry.tool)),
      after.tools
    ),
    languages: mergeLanguages(
      character.languages.filter((entry) => !languages.has(entry.language)),
      after.languages
    ),
    originFeats: mergeOriginFeats(
      character.originFeats.filter(
        (entry) =>
          entry.origin !== 'species' ||
          (!feats.has(entry.feat) && !after.originFeats.includes(entry.feat))
      ),
      after.originFeats
    ),
    invocations: mergeInvocations(
      character.invocations.filter((entry) => !invocations.has(entry)),
      after.invocations
    ),
    ...projectFeatureSpells(after.spellPicks, scopes, character, sources),
  };
}

/** Hit points belong to the classes, so only a new character follows a change
 *  to CON or a class level. Recomputing a stored character would silently heal
 *  it. */
export function recalculateHp(character: Character, context: CreationContext): Character {
  if (!context.isNew) return character;
  const levels: { hitDie: number; level: number }[] = [];
  for (const entry of character.classes) {
    const choice = classChoiceFor(context, entry.class);
    if (choice === undefined) return character;
    levels.push({ hitDie: choice.hitDie, level: entry.level });
  }
  const base = derivedHpMaxForClasses(character, levels);
  if (base === null) return character;
  const bonus = creationHpBonus(context, character);
  return { ...character, hp: hpWithBonus(base, bonus, character.hp.temp) };
}

function projectionsOf(character: Character, sources: CreationSources) {
  return featureChoiceProjections(
    character.featureChoices,
    featureScopes(sources, character).map((scope) => scope.feature)
  );
}

function gone(before: readonly string[], after: readonly string[]): Set<string> {
  const kept = new Set(after);
  return new Set(before.filter((ref) => !kept.has(ref)));
}

/** An Expertise pick raises a skill the character has; it never gave it, so
 *  losing the pick must not take the skill. */
function withoutExpertise(picks: { skills: string[]; expertise: string[] }): string[] {
  const given = [...picks.skills];
  for (const skill of picks.expertise) given.splice(given.indexOf(skill), 1);
  return given;
}

/** A feat taken twice and then once no longer opens its second set of picks. */
function isPastItsFeat(
  pick: CharacterFeatureChoice,
  scopes: readonly FeatureScope[],
  sources: CreationSources
): boolean {
  if (!repeatableFeatRefs(sources.content.feats ?? []).has(pick.feature)) return false;
  return syncFeatureChoices([pick], scopes).removed.length > 0;
}

/** The feats the character holds by a route other than a feature pick. */
function featsHeldElsewhere(character: Character): Set<string> {
  const held = new Set<string>();
  for (const entry of character.originFeats) {
    if (entry.origin === 'background') held.add(entry.feat);
  }
  for (const entry of character.epicBoons) held.add(entry.feat);
  for (const entry of character.grantPicks) {
    if (entry.feat !== null) held.add(entry.feat);
  }
  return held;
}

/** A spell pick belongs to the class that owns its feature. */
function projectFeatureSpells(
  picks: readonly FeatureSpellPick[],
  scopes: readonly FeatureScope[],
  character: Character,
  sources: CreationSources
): { spells: CharacterSpell[]; cantrips: CharacterCantrip[] } {
  const classOf = new Map<string, string>();
  for (const scope of scopes) {
    if (scope.classRef !== null && scope.classRef !== undefined) {
      classOf.set(scope.feature.ref, scope.classRef);
    }
  }
  const grants: SpellPickGrant[] = [];
  for (const pick of picks) {
    const classRef = classOf.get(pick.feature);
    if (classRef === undefined) continue;
    grants.push({ ...pick, class: classRef });
  }
  return projectSpellPicks(grants, character.spells, character.cantrips, (spell) =>
    spellLevel(spell, character, sources)
  );
}

/** The installed spell lists are the only place a pick's level is known. A
 *  subclass can add its own list, so it is searched too. */
function spellLevel(
  spell: string,
  character: Character,
  sources: CreationSources
): number | undefined {
  for (const options of Object.values(sources.classOptions)) {
    const choice = options.spells.find((entry) => entry.ref === spell);
    if (choice !== undefined) return choice.level;
  }
  for (const subclass of chosenSubclasses(sources, character)) {
    const choice = subclass.spells.find((entry) => entry.ref === spell);
    if (choice !== undefined) return choice.level;
  }
  return undefined;
}

/** The first class grants its saving throws; later classes do not. Removing the
 *  first class therefore hands them to the next one. */
function withClassSavingThrows(character: Character, sources: CreationSources): Character {
  const first = character.classes[0];
  if (first === undefined) {
    return {
      ...character,
      abilities: character.abilities.map((ability) => ({ ...ability, proficient: false })),
    };
  }
  const choice = classChoiceFor(sources, first.class);
  if (choice === undefined) return character;
  return {
    ...character,
    abilities: applyClassSavingThrows(character.abilities, choice.savingThrows),
  };
}

/** Keep only the picks every class and level still opens. Legal choices
 *  survive, and an ability bonus goes with the pick that held it. */
function withSyncedGrants(character: Character, sources: CreationSources): Character {
  const plan = buildGrantPlan(character.classes, sources.classes);
  return { ...character, ...syncGrants(plan, character.grantPicks, character.asiBonuses) };
}

/** Keep only the spells each class's level still allows. If that class's spell
 *  list has not arrived yet, its rows are left for validation. */
function withSyncedSpells(character: Character, sources: CreationSources): Character {
  let next = character;
  for (const entry of character.classes) {
    const choice = classChoiceFor(sources, entry.class);
    const options = sources.classOptions[entry.class];
    if (choice === undefined || options === undefined) continue;
    const subclass = subclassChoiceFor(sources, entry);
    const spellOptions = withPreparedPool(
      optionsWithSubclassSpells(options, subclass),
      entry.level,
      (ref) => sources.classOptions[ref],
    );
    if (spellOptions.spells.length === 0) continue;
    const plan = buildSpellPlan(choice, entry.level, subclass);
    const book = spellbookPicks(next.featureChoices, featuresForClass(sources, next, entry));
    next = {
      ...next,
      ...syncSpells(plan, spellOptions, next.spells, next.cantrips, choice.ref, book),
    };
  }
  return next;
}

/** Add fixed grants and keep only the choices the classes and background still
 *  allow. */
function withSyncedProficiencies(character: Character, sources: CreationSources): Character {
  const synced = syncProficiencies(
    proficiencyPlanFor(sources, character),
    character.skills,
    character.tools,
    featureChoiceProjections(character.featureChoices)
  );
  return { ...character, ...synced };
}

function mergeSkills(
  current: CharacterSkill[],
  added: readonly string[],
  expertise: readonly string[],
  dropped: readonly string[]
): CharacterSkill[] {
  const raised = new Set(expertise);
  const lowered = new Set(dropped);
  const rows = current.map((entry) => {
    if (raised.has(entry.skill)) return { ...entry, expertise: true };
    if (lowered.has(entry.skill)) return { ...entry, expertise: false };
    return entry;
  });
  for (const skill of added) {
    if (rows.some((entry) => entry.skill === skill)) continue;
    rows.push({ skill, proficient: true, expertise: raised.has(skill) });
  }
  return rows;
}

function mergeTools(current: CharacterTool[], added: readonly string[]): CharacterTool[] {
  const rows = [...current];
  for (const tool of added) {
    if (rows.some((entry) => entry.tool === tool)) continue;
    rows.push({ tool, proficient: true });
  }
  return rows;
}

function mergeLanguages(
  current: CharacterLanguage[],
  added: readonly string[]
): CharacterLanguage[] {
  const rows = [...current];
  for (const language of added) {
    if (rows.some((entry) => entry.language === language)) continue;
    rows.push({ language });
  }
  return rows;
}

function mergeOriginFeats(
  current: CharacterOriginFeat[],
  added: readonly string[]
): CharacterOriginFeat[] {
  const rows = [...current];
  for (const feat of added) {
    if (rows.some((entry) => entry.feat === feat)) continue;
    rows.push({ feat, origin: 'species' });
  }
  return rows;
}

function mergeInvocations(current: readonly string[], added: readonly string[]): string[] {
  const rows = [...current];
  for (const invocation of added) {
    if (!rows.includes(invocation)) rows.push(invocation);
  }
  return rows;
}
