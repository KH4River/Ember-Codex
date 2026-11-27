import type { DatabasePort } from '../db/DatabasePort';
import {
  listClasses,
  listClassOptions,
  proficiencyPlanFor,
} from '../db/repositories/creation-choices';
import { ABILITY_CODES } from '../models/Character';
import type { AbilityCode, Ref } from '../models/ContentPack';
import type { Character, ClassChoice, ClassOptions } from '../models/Character';
import {
  CLOSED_TABLES,
  resolveCode,
  resolveReference,
  type ClosedTable,
  type KeyedTable,
} from '../packs/references';
import { abilityModifier, effectiveAbilityScore } from './derive';
import { CharacterImportError } from './errors';
import {
  buildGrantPlan,
  grantContentProblems,
  grantPlanProblems,
} from './grants';
import { multiclassRequirementProblems } from './multiclass';
import { proficiencyProblems } from './proficiencies';
import {
  buildSpellPlan,
  spellContentProblems,
  spellPlanProblems,
} from './spells';

/** Every content reference a character names, resolved to this database's ids.
 *  Resolution happens before BEGIN, so a missing pack or a missing row leaves
 *  the database untouched. */

export interface ResolvedCharacter {
  speciesId: number;
  variantId: number | null;
  backgroundId: number;
  abilities: { abilityId: number; base: number; proficient: boolean }[];
  backgroundAsi: { abilityId: number; bonus: number }[];
  skills: { skillId: number; proficient: boolean }[];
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
  grantedSpells: { featureId: number; spellId: number }[];
  spells: { spellId: number; classId: number; prepared: boolean }[];
  cantrips: { spellId: number; classId: number }[];
  items: { itemId: number; quantity: number; equipped: boolean; attuned: boolean }[];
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
    classId: number;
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

class ReferenceResolver {
  readonly blockers: string[] = [];
  private readonly keyed = new Map<string, number>();
  private readonly codes = new Map<string, number>();
  private readonly missing = new Set<string>();

  constructor(
    private readonly port: DatabasePort,
    private readonly characterName: string,
  ) {}

  async keyedRef(table: KeyedTable, value: string | null): Promise<Reference> {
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
    if (resolution.reason === 'no-such-pack') {
      this.blockers.push(
        `character "${this.characterName}" uses "${value}"; install pack "${resolution.source}" first`,
      );
    } else {
      this.blockers.push(
        `character "${this.characterName}" uses "${value}"; no such ${prose(table)} is installed`,
      );
    }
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
        `character "${this.characterName}" uses "${value}"; no such ${prose(table)} exists`,
      );
    }
    return { found: false };
  }

  /** A required choice the file left out. */
  missingChoice(label: string): Reference {
    this.blockers.push(`character "${this.characterName}" has no ${label}`);
    return { found: false };
  }
}

export async function resolveCharacter(
  port: DatabasePort,
  character: Character,
): Promise<ResolvedCharacter> {
  const resolver = new ReferenceResolver(port, character.name);
  const resolved = await resolveAll(port, resolver, character);
  if (resolver.blockers.length > 0) throw new CharacterImportError(resolver.blockers);
  return resolved;
}

async function resolveAll(
  port: DatabasePort,
  resolver: ReferenceResolver,
  character: Character,
): Promise<ResolvedCharacter> {
  const species =
    character.species.trim() === ''
      ? resolver.missingChoice('species')
      : await resolver.keyedRef('species', character.species);
  const variant = await resolver.keyedRef('species_variant', character.variant);
  const background =
    character.background.trim() === ''
      ? resolver.missingChoice('background')
      : await resolver.keyedRef('background', character.background);

  await validateVariant(port, resolver, character.name, species, variant);
  await validateBackgroundAsi(port, resolver, character, background);
  const resolvedClasses = await classes(resolver, character);
  await validateProficiencies(port, resolver, character, background, resolvedClasses);
  await validateClassChoices(port, resolver, character);

  return {
    speciesId: idOf(species),
    variantId: nullableId(variant),
    backgroundId: idOf(background),
    abilities: await abilities(resolver, character),
    backgroundAsi: await backgroundAsi(resolver, character),
    skills: await skills(resolver, character),
    tools: await tools(resolver, character),
    languages: await languages(resolver, character),
    classes: resolvedClasses,
    grantPicks: await grantPicks(port, resolver, character),
    asiBonuses: await asiBonuses(resolver, character),
    originFeats: await originFeats(resolver, character),
    epicBoons: await epicBoons(resolver, character),
    grantedSpells: await grantedSpells(port, resolver, character),
    spells: await spells(resolver, character),
    cantrips: await cantrips(resolver, character),
    items: await items(resolver, character),
    conditions: await conditions(resolver, character),
    effects: await effects(resolver, character),
    damageModifiers: await damageModifiers(resolver, character),
    spellSlotSpends: await spellSlotSpends(resolver, character),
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
      `character "${characterName}" chose a variant that does not belong to its species`,
    );
  }
}

/** The distribution is app-enforced: zero rows means "not chosen yet", and a
 *  complete choice is exactly three rows summing to three, drawn from the
 *  background's own pool. */
async function validateBackgroundAsi(
  port: DatabasePort,
  resolver: ReferenceResolver,
  character: Character,
  background: Reference,
): Promise<void> {
  const rows = character.backgroundAsi;
  if (rows.length === 0) return;
  if (rows.length !== 3) {
    resolver.blockers.push(
      `character "${character.name}" must apply its background bonuses as three rows`,
    );
    return;
  }
  const twos = rows.filter((row) => row.bonus === 2).length;
  const ones = rows.filter((row) => row.bonus === 1).length;
  const distribution = twos === 0 ? ones === 3 : twos === 1 && ones === 2;
  if (!distribution) {
    resolver.blockers.push(
      `character "${character.name}" must apply +2/+1/+1 or +1/+1/+1 to its background abilities`,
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
      resolver.blockers.push(
        `character "${character.name}" takes a background bonus to ${row.ability}, which the background does not offer`,
      );
    }
  }
}

async function validateProficiencies(
  port: DatabasePort,
  resolver: ReferenceResolver,
  character: Character,
  background: Reference,
  resolvedClasses: ResolvedCharacter['classes'],
): Promise<void> {
  if (!background.found || resolvedClasses.length === 0) return;

  const plan = await proficiencyPlanFor(
    port,
    background.id,
    resolvedClasses.map((entry) => ({
      classId: entry.classId,
      subclassId: entry.subclassId,
    })),
  );
  for (const problem of proficiencyProblems(plan, character)) {
    resolver.blockers.push(`character "${character.name}" ${problem}`);
  }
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
    ),
    ...grantPlanProblems(plan, character.grantPicks, character.asiBonuses, false),
    ...grantContentProblems(character.grantPicks, options, scores),
    ...spellProblems(character, choices, options, scores),
  ];
  for (const problem of problems) {
    resolver.blockers.push(`character "${character.name}" must ${problem}`);
  }
}

function spellProblems(
  character: Character,
  choices: readonly ClassChoice[],
  options: ReadonlyMap<Ref, ClassOptions>,
  scores: Readonly<Record<AbilityCode, number>>,
): string[] {
  const problems: string[] = [];
  for (const entry of character.classes) {
    const choice = choices.find((candidate) => candidate.ref === entry.class);
    if (choice === undefined) continue;
    const plan = buildSpellPlan(choice, entry.level, castingModifier(choice, scores));
    const classOptions = options.get(entry.class) ?? emptyClassOptions();
    problems.push(
      ...spellPlanProblems(plan, character.spells, character.cantrips, entry.class),
      ...spellContentProblems(
        plan,
        character.spells,
        character.cantrips,
        entry.class,
        classOptions,
      ),
    );
  }
  problems.push(...straySpellClasses(character));
  return problems;
}

/** A spell row must name a class the character actually has. */
function straySpellClasses(character: Character): string[] {
  const known = new Set(character.classes.map((entry) => entry.class));
  const problems: string[] = [];
  for (const row of character.spells) {
    if (!known.has(row.class)) {
      problems.push(`use a class the character has for spell "${row.spell}"`);
    }
  }
  for (const row of character.cantrips) {
    if (!known.has(row.class)) {
      problems.push(`use a class the character has for cantrip "${row.spell}"`);
    }
  }
  return problems;
}

function castingModifier(
  choice: ClassChoice,
  scores: Readonly<Record<AbilityCode, number>>,
): number {
  if (choice.spellcastingAbility === null) return 0;
  return abilityModifier(scores[choice.spellcastingAbility] ?? 10);
}

function emptyClassOptions(): ClassOptions {
  return { feats: [], spells: [], weapons: [] };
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
    if (skillId.found) rows.push({ skillId: skillId.id, proficient: skill.proficient });
  }
  return rows;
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
        `character "${character.name}" takes "${pick.kind}" at class level ${pick.level}, but that class opens no such slot`,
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
        `character "${character.name}" has an ability bonus at class level ${bonus.level} pick ${bonus.pickNo} with no asi_or_feat pick`,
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

    const grant = await port.get<{ replaceable: number }>(
      'SELECT replaceable FROM granted_spell WHERE feature_id = ? AND spell_id = ?',
      [featureId.id, spellId.id],
    );
    if (grant === undefined || grant.replaceable !== 1) {
      resolver.blockers.push(
        `character "${character.name}" swaps in "${granted.spell}", but the feature does not grant it as a replaceable spell`,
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
      rows.push({ spellId: spellId.id, classId: classId.id, prepared: spell.prepared });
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
        `character "${character.name}" gives "${modifier.damageType}" ${modifier.relation} from more than one source`,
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
  resolver: ReferenceResolver,
  character: Character,
): Promise<ResolvedCharacter['spellSlotSpends']> {
  const rows: ResolvedCharacter['spellSlotSpends'] = [];
  for (const spend of character.spellSlotSpends) {
    const classId = await resolver.keyedRef('class', spend.class);
    if (classId.found) {
      rows.push({
        classId: classId.id,
        slotLevel: spend.slotLevel,
        spent: spend.spent,
        shortRestGeneration: spend.shortRestGeneration,
        longRestGeneration: spend.longRestGeneration,
      });
    }
  }
  return rows;
}
