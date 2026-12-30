import { EN } from '../i18n/en';
import { repeatableFeatRefs } from './ownedFeats';
import { translate, type MessageRef } from '../i18n/messages';
import type { DatabasePort } from '../db/DatabasePort';
import {
  listClasses,
  listClassOptions,
  proficiencyPlanFor,
} from '../db/repositories/creation-choices';
import { ABILITY_CODES } from '../models/Character';
import type { AbilityCode, Ref } from '../models/ContentPack';
import type { Character, ClassChoice, ClassOptions, CharacterFeatureChoicePayload } from '../models/Character';
import {
  CLOSED_TABLES,
  resolveCode,
  resolveReference,
  type ClosedTable,
  type KeyedTable,
} from '../packs/references';
import { effectiveAbilityScore } from './derive';
import { CharacterImportError } from './errors';
import {
  buildGrantPlan,
  grantContentProblems,
  grantPlanProblems,
} from './grants';
import { multiclassRequirementProblems } from './multiclass';
import { featureChoiceProjections } from './featureChoices';
import { proficiencyProblems, restoredMulticlassPlan } from './proficiencies';
import {
  buildSpellPlan,
  optionsWithSubclassSpells,
  withPreparedPool,
  spellContentProblems,
  spellPlanProblems,
} from './spells';

type Translate = (message: MessageRef) => string;

const defaultTranslate: Translate = (message) => translate(EN, message);

/** Every content reference a character names, resolved to this database's ids.
 *  Resolution happens before BEGIN, so a missing pack or a missing row leaves
 *  the database untouched. */

export type ResolvedFeatureChoicePayload =
  | { skillId: number }
  | { toolId: number }
  | { languageId: number }
  | { featId: number }
  | { spellId: number }
  | { abilityId: number }
  | { featureId: number }
  | { invocationId: number }
  | { valueText: string };

export interface ResolvedCharacter {
  speciesId: number;
  variantId: number | null;
  backgroundId: number;
  abilities: { abilityId: number; base: number; proficient: boolean }[];
  backgroundAsi: { abilityId: number; bonus: number }[];
  skills: { skillId: number; proficient: boolean; expertise: boolean }[];
  featureChoices: {
    featureId: number;
    choiceKey: string;
    pickNo: number;
    payload: ResolvedFeatureChoicePayload;
  }[];
  featChoices: {
    featId: number;
    choiceKey: string;
    pickNo: number;
    payload: ResolvedFeatureChoicePayload;
  }[];
  tools: { toolId: number; proficient: boolean }[];
  languages: { languageId: number }[];
  classes: { classId: number; level: number; subclassId: number | null }[];
  grantPicks: {
    classId: number;
    level: number;
    kind: string;
    pickNo: number;
    featId: number | null;
    itemId: number | null;
  }[];
  asiBonuses: {
    classId: number;
    level: number;
    pickNo: number;
    abilityId: number;
    bonus: number;
  }[];
  originFeats: { featId: number; origin: string }[];
  epicBoons: { featId: number; thresholdXp: number | null }[];
  invocations: { invocationId: number }[];
  grantedSpells: { featureId: number; spellId: number }[];
  spells: { spellId: number; classId: number; prepared: boolean; inSpellbook: boolean }[];
  cantrips: { spellId: number; classId: number }[];
  items: { itemId: number; quantity: number; equipped: boolean; attuned: boolean; pact: boolean }[];
  goldCp: number;
  coins?: Character['coins'];
  startingOptions: { optionId: number }[];
  purchases: { itemId: number; quantity: number; costCp: number }[];
  conditions: { conditionId: number; remainingRounds: number | null; severity: number }[];
  effects: {
    effectId: number;
    usesSpent: number;
    shortRestGeneration: number;
    longRestGeneration: number;
  }[];
  damageModifiers: {
    damageTypeId: number;
    relation: string;
    speciesId: number | null;
    variantId: number | null;
    featureId: number | null;
    itemId: number | null;
    conditionsNote: string | null;
  }[];
  spellSlotSpends: {
    pool: 'spellcasting' | 'pact';
    slotLevel: number;
    spent: number;
    shortRestGeneration: number;
    longRestGeneration: number;
  }[];
}

type Reference = { found: true; id: number } | { found: false };

function prose(table: string): string {
  return table.replace(/_/g, ' ');
}

/** A required id. Zero never reaches SQL: resolveCharacter throws while the
 *  blocker list is non-empty, and that result is discarded. */
function idOf(reference: Reference): number {
  if (reference.found) return reference.id;
  return 0;
}

async function totalLevelWarning(
  port: DatabasePort,
  character: Character,
  resolver: ReferenceResolver,
  taken: ResolvedCharacter['classes'],
): Promise<void> {
  const total = character.classes.reduce((sum, entry) => sum + entry.level, 0);
  if (total <= 20) return;
  const classes: string[] = [];
  for (const { classId, level } of taken) {
    const row = await port.get<{ name: string }>('SELECT name FROM class WHERE id = ?', [classId]);
    classes.push(`${row?.name} ${level}`);
  }
  resolver.warnings.push(
    resolver.t({
      key: 'problem.character.totalLevels',
      values: { name: character.name, total, classes: classes.join(', ') },
    }),
  );
}

class ReferenceResolver {
  readonly blockers: string[] = [];
  readonly warnings: string[] = [];
  private readonly keyed = new Map<string, number>();
  private readonly codes = new Map<string, number>();
  private readonly missing = new Set<string>();

  constructor(
    private readonly port: DatabasePort,
    private readonly characterName: string,
    readonly t: Translate,
  ) {}

  async keyedRef(table: KeyedTable, value: string | null): Promise<Reference> {
    const resolution = await this.lookupKeyed(table, value);
    if (resolution.found) return resolution;
    if (value === null) return resolution;

    const resolutionReason = await resolveReference(this.port, table, value, null);
    if (!resolutionReason.found && resolutionReason.reason === 'no-such-pack') {
      this.blockers.push(
        this.t({
          key: 'problem.ref.installPack',
          values: {
            name: this.characterName,
            ref: value,
            pack: resolutionReason.source ?? '',
          },
        }),
      );
    } else {
      this.blockers.push(
        this.t({
          key: 'problem.ref.noSuchInstalled',
          values: { name: this.characterName, ref: value, table: prose(table) },
        }),
      );
    }
    return { found: false };
  }

  /** A lookup that caches a miss without turning it into a blocker. The caller
   *  decides what to say after it has tried every table the ref could name. */
  async lookupKeyed(table: KeyedTable, value: string | null): Promise<Reference> {
    if (value === null) return { found: false };

    const cacheKey = `${table}:${value}`;
    const cached = this.keyed.get(cacheKey);
    if (cached !== undefined) return { found: true, id: cached };
    if (this.missing.has(cacheKey)) return { found: false };

    const resolution = await resolveReference(this.port, table, value, null);
    if (resolution.found) {
      this.keyed.set(cacheKey, resolution.id);
      return { found: true, id: resolution.id };
    }
    this.missing.add(cacheKey);
    return { found: false };
  }

  async codeRef(table: ClosedTable, value: string): Promise<Reference> {
    const cacheKey = `${table}:${value}`;
    const cached = this.codes.get(cacheKey);
    if (cached !== undefined) return { found: true, id: cached };

    const resolution = await resolveCode(this.port, table, value);
    if (resolution.found) {
      const row = await this.port.get<{ id: number }>(
        `SELECT id FROM "${table}" WHERE ${CLOSED_TABLES[table]} = ?`,
        [value],
      );
      if (row !== undefined) {
        this.codes.set(cacheKey, row.id);
        return { found: true, id: row.id };
      }
    }

    if (!this.missing.has(cacheKey)) {
      this.missing.add(cacheKey);
      this.blockers.push(
        this.t({
          key: 'problem.ref.noSuchExists',
          values: { name: this.characterName, ref: value, table: prose(table) },
        }),
      );
    }
    return { found: false };
  }

  /** A required choice the file left out. */
  missingChoice(label: string): Reference {
    this.blockers.push(
      this.t({
        key: 'problem.ref.noChoice',
        values: { name: this.characterName, label },
      }),
    );
    return { found: false };
  }
}

export async function resolveCharacter(
  port: DatabasePort,
  character: Character,
  t: Translate = defaultTranslate,
): Promise<CharacterResolution> {
  const resolver = new ReferenceResolver(port, character.name, t);
  const resolved = await resolveAll(port, resolver, character);
  if (resolver.blockers.length > 0) throw new CharacterImportError(resolver.blockers);
  return { resolved, warnings: resolver.warnings };
}

export interface CharacterResolution {
  resolved: ResolvedCharacter;
  warnings: string[];
}

async function resolveAll(
  port: DatabasePort,
  resolver: ReferenceResolver,
  character: Character,
): Promise<ResolvedCharacter> {
  const species =
    character.species.trim() === ''
      ? resolver.missingChoice(resolver.t({ key: 'field.species' }))
      : await resolver.keyedRef('species', character.species);
  const variant = await resolver.keyedRef('species_variant', character.variant);
  const background =
    character.background.trim() === ''
      ? resolver.missingChoice(resolver.t({ key: 'field.background' }))
      : await resolver.keyedRef('background', character.background);

  await validateVariant(port, resolver, character.name, species, variant);
  await validateBackgroundAsi(port, resolver, character, background);
  const resolvedClasses = await classes(resolver, character);
  await totalLevelWarning(port, character, resolver, resolvedClasses);
  await validateProficiencies(port, resolver, character, background, resolvedClasses);
  await validateClassChoices(port, resolver, character);
  const choiceRows = await featureChoices(port, resolver, character);

  return {
    speciesId: idOf(species),
    variantId: nullableId(variant),
    backgroundId: idOf(background),
    abilities: await abilities(resolver, character),
    backgroundAsi: await backgroundAsi(resolver, character),
    skills: await skills(resolver, character),
    featureChoices: choiceRows.feature,
    featChoices: choiceRows.feat,
    tools: await tools(resolver, character),
    languages: await languages(resolver, character),
    classes: resolvedClasses,
    grantPicks: await grantPicks(port, resolver, character),
    asiBonuses: await asiBonuses(resolver, character),
    originFeats: await originFeats(resolver, character),
    epicBoons: await epicBoons(resolver, character),
    invocations: await invocations(resolver, character),
    grantedSpells: await grantedSpells(port, resolver, character),
    spells: await spells(resolver, character),
    cantrips: await cantrips(resolver, character),
    items: await items(resolver, character),
    goldCp: character.goldCp,
    coins: character.coins,
    startingOptions: await startingOptions(resolver, character),
    purchases: await purchases(resolver, character),
    conditions: await conditions(resolver, character),
    effects: await effects(resolver, character),
    damageModifiers: await damageModifiers(resolver, character),
    spellSlotSpends: await spellSlotSpends(port, resolver, character),
  };
}

function nullableId(reference: Reference): number | null {
  if (!reference.found) return null;
  return reference.id;
}

async function validateVariant(
  port: DatabasePort,
  resolver: ReferenceResolver,
  characterName: string,
  species: Reference,
  variant: Reference,
): Promise<void> {
  if (!species.found || !variant.found) return;
  const row = await port.get<{ present: number }>(
    'SELECT 1 AS present FROM species_variant WHERE id = ? AND species_id = ?',
    [variant.id, species.id],
  );
  if (row === undefined) {
    resolver.blockers.push(
      resolver.t({
        key: 'problem.character.variant',
        values: { name: characterName },
      }),
    );
  }
}

/** The distribution is app-enforced: zero rows means "not chosen yet". A
 *  complete choice is either +2/+1 on two different background abilities or
 *  +1/+1/+1 on all three. A legacy +2/+1/+1 shape is kept and warned about;
 *  it never blocks an import. */
async function validateBackgroundAsi(
  port: DatabasePort,
  resolver: ReferenceResolver,
  character: Character,
  background: Reference,
): Promise<void> {
  const rows = character.backgroundAsi;
  if (rows.length === 0) return;

  const distributionProblem = backgroundAsiProblem(rows, resolver.t);
  if (distributionProblem !== null) {
    resolver.warnings.push(
      resolver.t({
        key: 'problem.character.warning',
        values: { name: character.name, problem: distributionProblem },
      }),
    );
  }
  if (!background.found) return;

  const pool = await port.all<{ code: string }>(
    `SELECT a.code
       FROM background_ability ba JOIN ability a ON a.id = ba.ability_id
      WHERE ba.background_id = ?`,
    [background.id],
  );
  const allowed = new Set(pool.map((row) => row.code));
  for (const row of rows) {
    if (!allowed.has(row.ability)) {
      resolver.warnings.push(
        resolver.t({
          key: 'problem.character.warning',
          values: {
            name: character.name,
            problem: resolver.t({
              key: 'problem.background.notOffered',
              values: { ability: row.ability },
            }),
          },
        }),
      );
    }
    if (effectiveAbilityScore(character, row.ability) > 20) {
      resolver.warnings.push(
        resolver.t({
          key: 'problem.character.warning',
          values: {
            name: character.name,
            problem: resolver.t({
              key: 'problem.background.above20',
              values: { ability: row.ability },
            }),
          },
        }),
      );
    }
  }
}

/** Null when the rows are one of the two legal shapes, otherwise a sentence
 *  the resolver prefixes with the character's name. */
export function backgroundAsiProblem(
  rows: Readonly<Character['backgroundAsi']>,
  t: Translate = defaultTranslate,
): string | null {
  const abilities = new Set(rows.map((row) => row.ability));
  if (abilities.size !== rows.length) {
    return t({ key: 'problem.background.sameAbility' });
  }
  if (rows.length === 2) {
    const twos = rows.filter((row) => row.bonus === 2).length;
    const ones = rows.filter((row) => row.bonus === 1).length;
    if (twos === 1 && ones === 1) return null;
    return t({ key: 'problem.background.twoShape' });
  }
  if (rows.length === 3) {
    if (rows.every((row) => row.bonus === 1)) return null;
    return t({ key: 'problem.background.threeShape' });
  }
  return t({ key: 'problem.background.threeShape' });
}

async function validateProficiencies(
  port: DatabasePort,
  resolver: ReferenceResolver,
  character: Character,
  background: Reference,
  resolvedClasses: ResolvedCharacter['classes'],
): Promise<void> {
  if (!background.found || resolvedClasses.length === 0) return;

  const taken = resolvedClasses.map((entry) => ({
    classId: entry.classId,
    subclassId: entry.subclassId,
  }));
  const optionFeatures = await selectedOptionFeatures(resolver, character);
  let plan = await proficiencyPlanFor(port, background.id, taken, optionFeatures);
  if (taken.length > 1) {
    const singles = [];
    for (const entry of taken) {
      singles.push(await proficiencyPlanFor(port, background.id, [entry], optionFeatures));
    }
    plan = restoredMulticlassPlan(plan, singles);
  }
  // A file written before feature choices existed carries the skills those
  // choices granted but not the choice rows. Holding it to the class pool
  // would refuse the character it describes, so with no pick rows the file's
  // own proficiencies are treated as owned; the edit page shows what is open.
  const projected = featureChoiceProjections(character.featureChoices);
  const owned =
    character.featureChoices.length === 0
      ? {
          skills: character.skills.map((entry) => entry.skill),
          tools: character.tools.map((entry) => entry.tool),
        }
      : projected;
  for (const problem of proficiencyProblems(plan, character, owned, resolver.t)) {
    resolver.blockers.push(
      resolver.t({
        key: 'problem.character.warning',
        values: { name: character.name, problem },
      }),
    );
  }
}

async function selectedOptionFeatures(
  resolver: ReferenceResolver,
  character: Character,
): Promise<number[]> {
  const ids: number[] = [];
  for (const pick of character.featureChoices) {
    if (!('feature' in pick.payload)) continue;
    const feature = await resolver.keyedRef('feature', pick.payload.feature);
    if (feature.found) ids.push(feature.id);
  }
  return ids;
}

/** Class picks and spells the character's classes and levels do not allow:
 *  a pick no slot opens, a pick that names the wrong branch, a duplicate feat,
 *  a missing score gate, a weapon the class cannot master, a spell the class
 *  does not list or a spell above its highest slot. Missing picks and empty
 *  spell lists are a draft, so the creator's save-ready check owns those. */
async function validateClassChoices(
  port: DatabasePort,
  resolver: ReferenceResolver,
  character: Character,
): Promise<void> {
  const choices = await listClasses(port);
  const known = character.classes.every((entry) =>
    choices.some((candidate) => candidate.ref === entry.class),
  );
  if (!known) return;

  const plan = buildGrantPlan(character.classes, choices);
  const options = await classOptionsFor(port, character.classes);
  const scores = effectiveScores(character);
  const problems = [
    ...multiclassRequirementProblems(
      character.classes,
      choices,
      scores,
      character.rules.obeyMulticlassRequirements,
      resolver.t,
    ),
    ...grantPlanProblems(
      plan,
      character.grantPicks,
      character.asiBonuses,
      false,
      resolver.t,
      repeatableFeatRefs([...options.values()].flatMap((entry) => entry.feats)),
    ),
    ...grantContentProblems(character.grantPicks, options, scores, resolver.t),
    ...spellProblems(character, choices, options, resolver.t),
  ];
  for (const problem of problems) {
    resolver.blockers.push(
      resolver.t({
        key: 'problem.character.must',
        values: { name: character.name, problem },
      }),
    );
  }
}

function spellProblems(
  character: Character,
  choices: readonly ClassChoice[],
  options: ReadonlyMap<Ref, ClassOptions>,
  t: Translate = defaultTranslate,
): string[] {
  const problems: string[] = [];
  for (const entry of character.classes) {
    const choice = choices.find((candidate) => candidate.ref === entry.class);
    if (choice === undefined) continue;
    const subclass = choice.subclasses.find(
      (candidate) => candidate.ref === entry.subclass,
    );
    const plan = buildSpellPlan(choice, entry.level, subclass);
    const classOptions = withPreparedPool(
      optionsWithSubclassSpells(options.get(entry.class) ?? emptyClassOptions(), subclass),
      entry.level,
      (ref) => options.get(ref),
    );
    problems.push(
      ...spellPlanProblems(
        plan,
        character.spells,
        character.cantrips,
        entry.class,
        t,
      ),
      ...spellContentProblems(
        plan,
        character.spells,
        character.cantrips,
        entry.class,
        classOptions,
        t,
      ),
    );
  }
  problems.push(...straySpellClasses(character, t));
  return problems;
}

/** A spell row must name a class the character actually has. */
function straySpellClasses(character: Character, t: Translate): string[] {
  const known = new Set(character.classes.map((entry) => entry.class));
  const problems: string[] = [];
  for (const row of character.spells) {
    if (!known.has(row.class)) {
      problems.push(
        t({ key: 'problem.spell.strayClass', values: { spell: row.spell } }),
      );
    }
  }
  for (const row of character.cantrips) {
    if (!known.has(row.class)) {
      problems.push(
        t({
          key: 'problem.spell.strayCantripClass',
          values: { spell: row.spell },
        }),
      );
    }
  }
  return problems;
}

function emptyClassOptions(): ClassOptions {
  return { feats: [], spells: [], weapons: [], invocations: [] };
}

async function classOptionsFor(
  port: DatabasePort,
  classes: readonly { class: Ref }[],
): Promise<Map<Ref, ClassOptions>> {
  const options = new Map<Ref, ClassOptions>();
  for (const entry of classes) {
    if (options.has(entry.class)) continue;
    options.set(entry.class, await listClassOptions(port, entry.class));
  }
  for (const own of [...options.values()]) {
    for (const pool of own.preparedPool ?? []) {
      if (options.has(pool.classRef)) continue;
      options.set(pool.classRef, await listClassOptions(port, pool.classRef));
    }
  }
  return options;
}

function effectiveScores(character: Character): Record<AbilityCode, number> {
  const scores = {} as Record<AbilityCode, number>;
  for (const ability of ABILITY_CODES) {
    scores[ability] = effectiveAbilityScore(character, ability);
  }
  return scores;
}

async function abilities(
  resolver: ReferenceResolver,
  character: Character,
): Promise<ResolvedCharacter['abilities']> {
  const rows: ResolvedCharacter['abilities'] = [];
  for (const ability of character.abilities) {
    const abilityId = await resolver.codeRef('ability', ability.ability);
    if (abilityId.found) {
      rows.push({ abilityId: abilityId.id, base: ability.base, proficient: ability.proficient });
    }
  }
  return rows;
}

async function backgroundAsi(
  resolver: ReferenceResolver,
  character: Character,
): Promise<ResolvedCharacter['backgroundAsi']> {
  const rows: ResolvedCharacter['backgroundAsi'] = [];
  for (const asi of character.backgroundAsi) {
    const abilityId = await resolver.codeRef('ability', asi.ability);
    if (abilityId.found) rows.push({ abilityId: abilityId.id, bonus: asi.bonus });
  }
  return rows;
}

async function skills(
  resolver: ReferenceResolver,
  character: Character,
): Promise<ResolvedCharacter['skills']> {
  const rows: ResolvedCharacter['skills'] = [];
  for (const skill of character.skills) {
    const skillId = await resolver.keyedRef('skill', skill.skill);
    if (skillId.found) {
      rows.push({
        skillId: skillId.id,
        proficient: skill.proficient,
        expertise: skill.expertise,
      });
    }
  }
  return rows;
}

async function featureChoices(
  port: DatabasePort,
  resolver: ReferenceResolver,
  character: Character,
): Promise<{
  feature: ResolvedCharacter['featureChoices'];
  feat: ResolvedCharacter['featChoices'];
}> {
  const feature: ResolvedCharacter['featureChoices'] = [];
  const feat: ResolvedCharacter['featChoices'] = [];
  for (const pick of character.featureChoices) {
    const featureId = await resolver.lookupKeyed('feature', pick.feature);
    if (featureId.found) {
      const choice = await port.get<{ present: number }>(
        'SELECT 1 AS present FROM feature_choice WHERE feature_id = ? AND choice_key = ?',
        [featureId.id, pick.choiceKey],
      );
      if (choice === undefined) {
        resolver.blockers.push(
          resolver.t({
            key: 'problem.featureChoice.undeclared',
            values: { name: character.name, choice: pick.choiceKey },
          }),
        );
        continue;
      }
      const payload = await resolveChoicePayload(resolver, pick.payload);
      if (payload === null) continue;
      feature.push({
        featureId: featureId.id,
        choiceKey: pick.choiceKey,
        pickNo: pick.pickNo,
        payload,
      });
      continue;
    }

    const featId = await resolver.lookupKeyed('feat', pick.feature);
    if (!featId.found) {
      resolver.blockers.push(
        resolver.t({
          key: 'problem.featureChoice.undeclared',
          values: { name: character.name, choice: pick.choiceKey },
        }),
      );
      continue;
    }
    const choice = await port.get<{ present: number }>(
      'SELECT 1 AS present FROM feat_choice WHERE feat_id = ? AND choice_key = ?',
      [featId.id, pick.choiceKey],
    );
    if (choice === undefined) {
      resolver.blockers.push(
        resolver.t({
          key: 'problem.featureChoice.undeclared',
          values: { name: character.name, choice: pick.choiceKey },
        }),
      );
      continue;
    }
    const payload = await resolveChoicePayload(resolver, pick.payload);
    if (payload === null) continue;
    feat.push({
      featId: featId.id,
      choiceKey: pick.choiceKey,
      pickNo: pick.pickNo,
      payload,
    });
  }
  return { feature, feat };
}

async function resolveChoicePayload(
  resolver: ReferenceResolver,
  payload: CharacterFeatureChoicePayload,
): Promise<ResolvedFeatureChoicePayload | null> {
  if ('skill' in payload) {
    const skill = await resolver.keyedRef('skill', payload.skill);
    if (!skill.found) return null;
    return { skillId: skill.id };
  }
  if ('tool' in payload) {
    const tool = await resolver.keyedRef('tool', payload.tool);
    if (!tool.found) return null;
    return { toolId: tool.id };
  }
  if ('language' in payload) {
    const language = await resolver.keyedRef('language', payload.language);
    if (!language.found) return null;
    return { languageId: language.id };
  }
  if ('feat' in payload) {
    const feat = await resolver.keyedRef('feat', payload.feat);
    if (!feat.found) return null;
    return { featId: feat.id };
  }
  if ('spell' in payload) {
    const spell = await resolver.keyedRef('spell', payload.spell);
    if (!spell.found) return null;
    return { spellId: spell.id };
  }
  if ('ability' in payload) {
    const ability = await resolver.codeRef('ability', payload.ability);
    if (!ability.found) return null;
    return { abilityId: ability.id };
  }
  if ('feature' in payload) {
    const feature = await resolver.keyedRef('feature', payload.feature);
    if (!feature.found) return null;
    return { featureId: feature.id };
  }
  if ('invocation' in payload) {
    const invocation = await resolver.keyedRef('invocation', payload.invocation);
    if (!invocation.found) return null;
    return { invocationId: invocation.id };
  }
  return { valueText: payload.valueText };
}

async function tools(
  resolver: ReferenceResolver,
  character: Character,
): Promise<ResolvedCharacter['tools']> {
  const rows: ResolvedCharacter['tools'] = [];
  for (const tool of character.tools) {
    const toolId = await resolver.keyedRef('tool', tool.tool);
    if (toolId.found) rows.push({ toolId: toolId.id, proficient: tool.proficient });
  }
  return rows;
}

async function languages(
  resolver: ReferenceResolver,
  character: Character,
): Promise<ResolvedCharacter['languages']> {
  const rows: ResolvedCharacter['languages'] = [];
  for (const language of character.languages) {
    const languageId = await resolver.keyedRef('language', language.language);
    if (languageId.found) rows.push({ languageId: languageId.id });
  }
  return rows;
}

async function classes(
  resolver: ReferenceResolver,
  character: Character,
): Promise<ResolvedCharacter['classes']> {
  const rows: ResolvedCharacter['classes'] = [];
  for (const entry of character.classes) {
    const classId = await resolver.keyedRef('class', entry.class);
    const subclassId = await resolver.keyedRef('subclass', entry.subclass);
    if (!classId.found) continue;
    if (entry.subclass !== null && !subclassId.found) continue;
    rows.push({
      classId: classId.id,
      level: entry.level,
      subclassId: nullableId(subclassId),
    });
  }
  return rows;
}

async function grantPicks(
  port: DatabasePort,
  resolver: ReferenceResolver,
  character: Character,
): Promise<ResolvedCharacter['grantPicks']> {
  const rows: ResolvedCharacter['grantPicks'] = [];
  for (const pick of character.grantPicks) {
    const classId = await resolver.keyedRef('class', pick.class);
    const featId = await resolver.keyedRef('feat', pick.feat);
    const itemId = await resolver.keyedRef('item', pick.item);
    if (!classId.found) continue;
    if (pick.feat !== null && !featId.found) continue;
    if (pick.item !== null && !itemId.found) continue;

    const slot = await port.get<{ present: number }>(
      `SELECT 1 AS present FROM class_grant_slot
        WHERE class_id = ? AND class_level = ? AND grant_kind = ?`,
      [classId.id, pick.level, pick.kind],
    );
    if (slot === undefined) {
      resolver.blockers.push(
        resolver.t({
          key: 'problem.grant.slotMissing',
          values: {
            name: character.name,
            kind: pick.kind,
            level: pick.level,
          },
        }),
      );
      continue;
    }
    rows.push({
      classId: classId.id,
      level: pick.level,
      kind: pick.kind,
      pickNo: pick.pickNo,
      featId: nullableId(featId),
      itemId: nullableId(itemId),
    });
  }
  return rows;
}

async function asiBonuses(
  resolver: ReferenceResolver,
  character: Character,
): Promise<ResolvedCharacter['asiBonuses']> {
  const rows: ResolvedCharacter['asiBonuses'] = [];
  const asiPicks = new Set(
    character.grantPicks
      .filter((pick) => pick.kind === 'asi_or_feat' && pick.feat === null)
      .map((pick) => `${pick.class}:${pick.level}:${pick.pickNo}`),
  );
  for (const bonus of character.asiBonuses) {
    const classId = await resolver.keyedRef('class', bonus.class);
    const abilityId = await resolver.codeRef('ability', bonus.ability);
    if (!classId.found) continue;
    if (!asiPicks.has(`${bonus.class}:${bonus.level}:${bonus.pickNo}`)) {
      resolver.blockers.push(
        resolver.t({
          key: 'problem.grant.asiWithoutPick',
          values: {
            name: character.name,
            level: bonus.level,
            pick: bonus.pickNo,
          },
        }),
      );
      continue;
    }
    if (abilityId.found) {
      rows.push({
        classId: classId.id,
        level: bonus.level,
        pickNo: bonus.pickNo,
        abilityId: abilityId.id,
        bonus: bonus.bonus,
      });
    }
  }
  return rows;
}

async function originFeats(
  resolver: ReferenceResolver,
  character: Character,
): Promise<ResolvedCharacter['originFeats']> {
  const rows: ResolvedCharacter['originFeats'] = [];
  for (const feat of character.originFeats) {
    const featId = await resolver.keyedRef('feat', feat.feat);
    if (featId.found) rows.push({ featId: featId.id, origin: feat.origin });
  }
  return rows;
}

async function epicBoons(
  resolver: ReferenceResolver,
  character: Character,
): Promise<ResolvedCharacter['epicBoons']> {
  const rows: ResolvedCharacter['epicBoons'] = [];
  for (const boon of character.epicBoons) {
    const featId = await resolver.keyedRef('feat', boon.feat);
    if (featId.found) rows.push({ featId: featId.id, thresholdXp: boon.thresholdXp });
  }
  return rows;
}

async function invocations(
  resolver: ReferenceResolver,
  character: Character,
): Promise<ResolvedCharacter['invocations']> {
  const rows: ResolvedCharacter['invocations'] = [];
  for (const invocation of character.invocations) {
    const invocationId = await resolver.keyedRef('invocation', invocation);
    if (invocationId.found) rows.push({ invocationId: invocationId.id });
  }
  return rows;
}

async function grantedSpells(
  port: DatabasePort,
  resolver: ReferenceResolver,
  character: Character,
): Promise<ResolvedCharacter['grantedSpells']> {
  const rows: ResolvedCharacter['grantedSpells'] = [];
  for (const granted of character.grantedSpells) {
    const featureId = await resolver.keyedRef('feature', granted.feature);
    const spellId = await resolver.keyedRef('spell', granted.spell);
    if (!featureId.found || !spellId.found) continue;

    // The spell is one the feature offers, or takes the place of one it grants.
    const legal = await port.get(
      `SELECT 1 FROM granted_spell
        WHERE feature_id = ? AND spell_id = ? AND replaceable = 1
       UNION
       SELECT 1
         FROM granted_spell gs
         JOIN spell given ON given.id = gs.spell_id
         JOIN class_spell cs ON cs.class_id = gs.swap_class_id
         JOIN spell taken ON taken.id = cs.spell_id
        WHERE gs.feature_id = ? AND taken.id = ? AND taken.spell_level = given.spell_level`,
      [featureId.id, spellId.id, featureId.id, spellId.id],
    );
    if (legal === undefined) {
      resolver.blockers.push(
        resolver.t({
          key: 'problem.grantedSpell.notReplaceable',
          values: { name: character.name, spell: granted.spell },
        }),
      );
      continue;
    }
    rows.push({ featureId: featureId.id, spellId: spellId.id });
  }
  return rows;
}

async function spells(
  resolver: ReferenceResolver,
  character: Character,
): Promise<ResolvedCharacter['spells']> {
  const rows: ResolvedCharacter['spells'] = [];
  for (const spell of character.spells) {
    const spellId = await resolver.keyedRef('spell', spell.spell);
    const classId = await resolver.keyedRef('class', spell.class);
    if (spellId.found && classId.found) {
      rows.push({
        spellId: spellId.id,
        classId: classId.id,
        prepared: spell.prepared,
        inSpellbook: spell.inSpellbook,
      });
    }
  }
  return rows;
}

async function cantrips(
  resolver: ReferenceResolver,
  character: Character,
): Promise<ResolvedCharacter['cantrips']> {
  const rows: ResolvedCharacter['cantrips'] = [];
  for (const cantrip of character.cantrips) {
    const spellId = await resolver.keyedRef('spell', cantrip.spell);
    const classId = await resolver.keyedRef('class', cantrip.class);
    if (spellId.found && classId.found) {
      rows.push({ spellId: spellId.id, classId: classId.id });
    }
  }
  return rows;
}

async function items(
  resolver: ReferenceResolver,
  character: Character,
): Promise<ResolvedCharacter['items']> {
  const rows: ResolvedCharacter['items'] = [];
  for (const item of character.items) {
    const itemId = await resolver.keyedRef('item', item.item);
    if (itemId.found) {
      rows.push({
        itemId: itemId.id,
        quantity: item.quantity,
        equipped: item.equipped,
        attuned: item.attuned,
        pact: item.pact === true,
      });
    }
  }
  return rows;
}

async function startingOptions(
  resolver: ReferenceResolver,
  character: Character,
): Promise<ResolvedCharacter['startingOptions']> {
  const rows: ResolvedCharacter['startingOptions'] = [];
  for (const option of character.startingOptions) {
    const optionId = await resolver.keyedRef('starting_equipment_option', option);
    if (optionId.found) rows.push({ optionId: optionId.id });
  }
  return rows;
}

async function purchases(
  resolver: ReferenceResolver,
  character: Character,
): Promise<ResolvedCharacter['purchases']> {
  const rows: ResolvedCharacter['purchases'] = [];
  for (const purchase of character.purchases) {
    const itemId = await resolver.keyedRef('item', purchase.item);
    if (itemId.found) {
      rows.push({
        itemId: itemId.id,
        quantity: purchase.quantity,
        costCp: purchase.costCp,
      });
    }
  }
  return rows;
}

async function conditions(
  resolver: ReferenceResolver,
  character: Character,
): Promise<ResolvedCharacter['conditions']> {
  const rows: ResolvedCharacter['conditions'] = [];
  for (const condition of character.conditions) {
    const conditionId = await resolver.keyedRef('condition', condition.condition);
    if (conditionId.found) {
      rows.push({
        conditionId: conditionId.id,
        remainingRounds: condition.remainingRounds,
        severity: condition.severity,
      });
    }
  }
  return rows;
}

async function effects(
  resolver: ReferenceResolver,
  character: Character,
): Promise<ResolvedCharacter['effects']> {
  const rows: ResolvedCharacter['effects'] = [];
  for (const effect of character.effects) {
    const effectId = await resolver.keyedRef('effect', effect.effect);
    if (effectId.found) {
      rows.push({
        effectId: effectId.id,
        usesSpent: effect.usesSpent,
        shortRestGeneration: effect.shortRestGeneration,
        longRestGeneration: effect.longRestGeneration,
      });
    }
  }
  return rows;
}

async function damageModifiers(
  resolver: ReferenceResolver,
  character: Character,
): Promise<ResolvedCharacter['damageModifiers']> {
  const rows: ResolvedCharacter['damageModifiers'] = [];
  for (const modifier of character.damageModifiers) {
    const damageTypeId = await resolver.codeRef('damage_type', modifier.damageType);
    const speciesId = await resolver.keyedRef('species', modifier.species);
    const variantId = await resolver.keyedRef('species_variant', modifier.variant);
    const featureId = await resolver.keyedRef('feature', modifier.feature);
    const itemId = await resolver.keyedRef('item', modifier.item);
    if (!damageTypeId.found) continue;
    if (modifier.species !== null && !speciesId.found) continue;
    if (modifier.variant !== null && !variantId.found) continue;
    if (modifier.feature !== null && !featureId.found) continue;
    if (modifier.item !== null && !itemId.found) continue;

    const owners = [speciesId, variantId, featureId, itemId].filter((owner) => owner.found);
    if (owners.length > 1) {
      resolver.blockers.push(
        resolver.t({
          key: 'problem.damage.duplicateSource',
          values: {
            name: character.name,
            type: modifier.damageType,
            relation: modifier.relation,
          },
        }),
      );
      continue;
    }
    rows.push({
      damageTypeId: damageTypeId.id,
      relation: modifier.relation,
      speciesId: nullableId(speciesId),
      variantId: nullableId(variantId),
      featureId: nullableId(featureId),
      itemId: nullableId(itemId),
      conditionsNote: modifier.conditionsNote,
    });
  }
  return rows;
}

async function spellSlotSpends(
  port: DatabasePort,
  resolver: ReferenceResolver,
  character: Character,
): Promise<ResolvedCharacter['spellSlotSpends']> {
  const rows: ResolvedCharacter['spellSlotSpends'] = [];
  for (const spend of character.spellSlotSpends) {
    const pool = await slotPoolFor(port, resolver, spend);
    rows.push({
      pool,
      slotLevel: spend.slotLevel,
      spent: spend.spent,
      shortRestGeneration: spend.shortRestGeneration,
      longRestGeneration: spend.longRestGeneration,
    });
  }
  return rows;
}

/** Pre-013 files named a class. The class's progression decides whether that
 *  pool is Pact Magic; the export from now on writes the pool directly. */
async function slotPoolFor(
  port: DatabasePort,
  resolver: ReferenceResolver,
  spend: Character['spellSlotSpends'][number],
): Promise<'spellcasting' | 'pact'> {
  if (spend.legacyClass === undefined) return spend.pool;
  const classId = await resolver.keyedRef('class', spend.legacyClass);
  if (!classId.found) return spend.pool;
  const row = await port.get<{ casting_progression: string }>(
    'SELECT casting_progression FROM class WHERE id = ?',
    [classId.id],
  );
  if (row?.casting_progression === 'pact') return 'pact';
  return spend.pool;
}
