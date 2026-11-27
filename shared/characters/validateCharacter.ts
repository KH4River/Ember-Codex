import type {
  Character,
  CharacterAbility,
  CharacterAsiBonus,
  CharacterBackgroundAsi,
  CharacterCantrip,
  CharacterClass,
  CharacterCondition,
  CharacterDamageModifier,
  CharacterEffectUses,
  CharacterEpicBoon,
  CharacterGrantPick,
  CharacterGrantedSpell,
  CharacterItem,
  CharacterLanguage,
  CharacterOriginFeat,
  CharacterSkill,
  CharacterSpell,
  CharacterSpellSlotSpend,
  CharacterTool,
  HpType,
  OriginFeatOrigin,
} from '../models/Character';
import { ABILITY_CODES, ABILITY_METHODS } from '../models/Character';
import type { DamageRelation } from '../models/ContentPack';
import { CharacterValidationError } from './errors';

/** Phase 1 of importing a character: the file's shape, entirely before any
 *  reference lookup or transaction. A missing collection means "none", the
 *  same rule the pack format uses; an unknown key is a typo, not a choice. */

const CHARACTER_KEYS = [
  'uuid',
  'name',
  'image',
  'species',
  'variant',
  'background',
  'experiencePoints',
  'hp',
  'inspiration',
  'rests',
  'identity',
  'rules',
  'abilities',
  'backgroundAsi',
  'skills',
  'tools',
  'languages',
  'classes',
  'grantPicks',
  'asiBonuses',
  'originFeats',
  'epicBoons',
  'grantedSpells',
  'spells',
  'cantrips',
  'items',
  'conditions',
  'effects',
  'damageModifiers',
  'spellSlotSpends',
] as const;

const UUID_PATTERN = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function describe(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'an array';
  return typeof value;
}

class CharacterReader {
  readonly problems: string[] = [];

  private readonly data: Record<string, unknown>;

  constructor(input: Record<string, unknown>) {
    this.data = input;
  }

  /** A required object; a missing or wrong value is one problem, and the
   *  caller receives an empty object so the shape checks below stay simple. */
  object(key: string, required = true): Record<string, unknown> {
    const value = this.data[key];
    if (value === undefined && !required) return {};
    if (!isObject(value)) {
      this.problems.push(`"${key}" must be an object, got ${describe(value)}`);
      return {};
    }
    return value;
  }

  string(source: Record<string, unknown>, key: string, label: string): string {
    const value = source[key];
    if (typeof value !== 'string') {
      this.problems.push(`${label} must be a string, got ${describe(value)}`);
      return '';
    }
    return value;
  }

  requiredString(source: Record<string, unknown>, key: string, label: string): string {
    const value = this.string(source, key, label);
    if (value.trim() === '') this.problems.push(`${label} cannot be empty`);
    return value;
  }

  nullableString(source: Record<string, unknown>, key: string, label: string): string | null {
    const value = source[key];
    if (value === undefined || value === null) return null;
    if (typeof value !== 'string') {
      this.problems.push(`${label} must be a string or null, got ${describe(value)}`);
      return null;
    }
    return value;
  }

  boolean(source: Record<string, unknown>, key: string, label: string): boolean {
    const value = source[key];
    if (typeof value !== 'boolean') {
      this.problems.push(`${label} must be true or false, got ${describe(value)}`);
      return false;
    }
    return value;
  }

  integer(source: Record<string, unknown>, key: string, label: string, fallback: number): number {
    const value = source[key];
    if (typeof value !== 'number' || !Number.isInteger(value)) {
      this.problems.push(`${label} must be an integer, got ${describe(value)}`);
      return fallback;
    }
    return value;
  }

  integerOrNull(
    source: Record<string, unknown>,
    key: string,
    label: string,
  ): number | null {
    const value = source[key];
    if (value === undefined || value === null) return null;
    if (typeof value !== 'number' || !Number.isInteger(value)) {
      this.problems.push(`${label} must be an integer or null, got ${describe(value)}`);
      return null;
    }
    return value;
  }

  rows(key: string, label: string): Record<string, unknown>[] {
    const value = this.data[key];
    if (value === undefined) return [];
    if (!Array.isArray(value)) {
      this.problems.push(`"${key}" must be an array of ${label}, got ${describe(value)}`);
      return [];
    }
    const rows: Record<string, unknown>[] = [];
    value.forEach((row, index) => {
      if (!isObject(row)) {
        this.problems.push(`"${key}"[${index}] must be an object, got ${describe(row)}`);
        return;
      }
      rows.push(row);
    });
    return rows;
  }

  oneOf<T extends string>(
    source: Record<string, unknown>,
    key: string,
    label: string,
    allowed: readonly T[],
    fallback: T,
  ): T {
    const value = source[key];
    if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
      this.problems.push(`${label} must be one of ${allowed.join(', ')}, got ${JSON.stringify(value)}`);
      return fallback;
    }
    return value as T;
  }
}

/** Packs own these values; the file names them by code. */
const RELATIONS: readonly DamageRelation[] = ['resistant', 'immune', 'vulnerable'];
const ORIGINS: readonly OriginFeatOrigin[] = ['background', 'species'];
const HP_TYPES: readonly HpType[] = ['fixed', 'rolled'];

export function validateCharacterStructure(input: unknown): Character {
  if (!isObject(input)) {
    throw new CharacterValidationError([
      `a character file must be a JSON object, got ${describe(input)}`,
    ]);
  }
  if (input['format'] !== 'ember-codex.character') {
    throw new CharacterValidationError([
      `"format" must be "ember-codex.character", got ${JSON.stringify(input['format'])}`,
    ]);
  }
  if (input['formatVersion'] !== 1) {
    throw new CharacterValidationError([
      `"formatVersion" must be 1, got ${JSON.stringify(input['formatVersion'])}`,
    ]);
  }
  for (const key of Object.keys(input)) {
    if (key !== 'format' && key !== 'formatVersion' && key !== 'character') {
      throw new CharacterValidationError([
        `unknown top-level key "${key}"; a character file has format, formatVersion, character`,
      ]);
    }
  }

  const raw = input['character'];
  if (!isObject(raw)) {
    throw new CharacterValidationError([
      `"character" must be an object, got ${describe(raw)}`,
    ]);
  }
  for (const key of Object.keys(raw)) {
    if (!(CHARACTER_KEYS as readonly string[]).includes(key)) {
      throw new CharacterValidationError([
        `unknown character key "${key}"; a character has ${CHARACTER_KEYS.join(', ')}`,
      ]);
    }
  }

  const reader = new CharacterReader(raw);
  const character = readCharacter(reader, raw);
  if (reader.problems.length > 0) throw new CharacterValidationError(reader.problems);
  return character;
}

function readCharacter(reader: CharacterReader, raw: Record<string, unknown>): Character {
  const uuid = reader.requiredString(raw, 'uuid', 'the uuid');
  if (uuid !== '' && !UUID_PATTERN.test(uuid)) {
    reader.problems.push(`"uuid" must be a canonical 36-character uuid, got "${uuid}"`);
  }

  return {
    uuid,
    name: reader.requiredString(raw, 'name', 'the name'),
    image: readImage(reader, reader.object('image', false)),
    species: reader.requiredString(raw, 'species', 'the species reference'),
    variant: reader.nullableString(raw, 'variant', 'the variant reference'),
    background: reader.requiredString(raw, 'background', 'the background reference'),
    experiencePoints: readExperiencePoints(reader, raw),
    hp: readHp(reader, reader.object('hp')),
    inspiration: reader.boolean(raw, 'inspiration', 'inspiration'),
    rests: readRests(reader, reader.object('rests', false)),
    identity: readIdentity(reader, reader.object('identity', false)),
    rules: readRules(reader, reader.object('rules', false)),
    abilities: reader.rows('abilities', 'abilities').map((row) => readAbility(reader, row)),
    backgroundAsi: reader
      .rows('backgroundAsi', 'background bonuses')
      .map((row) => readBackgroundAsi(reader, row)),
    skills: reader.rows('skills', 'skills').map((row) => readSkill(reader, row)),
    tools: reader.rows('tools', 'tools').map((row) => readTool(reader, row)),
    languages: reader.rows('languages', 'languages').map((row) => readLanguage(reader, row)),
    classes: reader.rows('classes', 'classes').map((row) => readClass(reader, row)),
    grantPicks: reader
      .rows('grantPicks', 'grant picks')
      .map((row) => readGrantPick(reader, row)),
    asiBonuses: reader.rows('asiBonuses', 'asi bonuses').map((row) => readAsiBonus(reader, row)),
    originFeats: reader
      .rows('originFeats', 'origin feats')
      .map((row) => readOriginFeat(reader, row)),
    epicBoons: reader.rows('epicBoons', 'epic boons').map((row) => readEpicBoon(reader, row)),
    grantedSpells: reader
      .rows('grantedSpells', 'granted spells')
      .map((row) => readGrantedSpell(reader, row)),
    spells: reader.rows('spells', 'spells').map((row) => readSpell(reader, row)),
    cantrips: reader.rows('cantrips', 'cantrips').map((row) => readCantrip(reader, row)),
    items: reader.rows('items', 'items').map((row) => readItem(reader, row)),
    conditions: reader.rows('conditions', 'conditions').map((row) => readCondition(reader, row)),
    effects: reader.rows('effects', 'effects').map((row) => readEffect(reader, row)),
    damageModifiers: reader
      .rows('damageModifiers', 'damage modifiers')
      .map((row) => readDamageModifier(reader, row)),
    spellSlotSpends: reader
      .rows('spellSlotSpends', 'spell slot spends')
      .map((row) => readSpellSlotSpend(reader, row)),
  };
}

function readImage(reader: CharacterReader, raw: Record<string, unknown>): Character['image'] {
  return {
    src: reader.nullableString(raw, 'src', '"image.src"'),
    altText: reader.nullableString(raw, 'altText', '"image.altText"'),
  };
}

function readHp(reader: CharacterReader, raw: Record<string, unknown>): Character['hp'] {
  return {
    max: reader.integer(raw, 'max', '"hp.max"', 1),
    current: reader.integer(raw, 'current', '"hp.current"', 0),
    temp: reader.integer(raw, 'temp', '"hp.temp"', 0),
  };
}

function readExperiencePoints(
  reader: CharacterReader,
  raw: Record<string, unknown>,
): number | null {
  if (raw['experiencePoints'] === undefined) return 0;
  return reader.integerOrNull(raw, 'experiencePoints', 'the experience points');
}

function readRests(reader: CharacterReader, raw: Record<string, unknown>): Character['rests'] {
  return {
    short: reader.integer(raw, 'short', '"rests.short"', 0),
    long: reader.integer(raw, 'long', '"rests.long"', 0),
  };
}

/** Missing identity keys are absent, not invalid: files written before 005
 *  simply have no narrative fields. */
function readIdentity(
  reader: CharacterReader,
  raw: Record<string, unknown>,
): Character['identity'] {
  return {
    alignment: reader.nullableString(raw, 'alignment', '"identity.alignment"'),
    appearance: reader.nullableString(raw, 'appearance', '"identity.appearance"'),
    backstory: reader.nullableString(raw, 'backstory', '"identity.backstory"'),
    personalityTraits: reader.nullableString(
      raw,
      'personalityTraits',
      '"identity.personalityTraits"',
    ),
    ideals: reader.nullableString(raw, 'ideals', '"identity.ideals"'),
    bonds: reader.nullableString(raw, 'bonds', '"identity.bonds"'),
    flaws: reader.nullableString(raw, 'flaws', '"identity.flaws"'),
  };
}

function readRules(reader: CharacterReader, raw: Record<string, unknown>): Character['rules'] {
  return {
    hpType: reader.oneOf(raw, 'hpType', '"rules.hpType"', HP_TYPES, 'fixed'),
    hpRollL1: reader.integerOrNull(raw, 'hpRollL1', '"rules.hpRollL1"'),
    ignoreCoinWeight: readBooleanOrDefault(reader, raw, 'ignoreCoinWeight', '"rules.ignoreCoinWeight"', true),
    obeyMulticlassRequirements: readBooleanOrDefault(
      reader,
      raw,
      'obeyMulticlassRequirements',
      '"rules.obeyMulticlassRequirements"',
      true,
    ),
    abilityMethod: readAbilityMethod(reader, raw),
  };
}

/** Files written before the method existed are manual: that was the only
 *  way to enter a score at the time. */
function readAbilityMethod(
  reader: CharacterReader,
  raw: Record<string, unknown>,
): Character['rules']['abilityMethod'] {
  if (raw['abilityMethod'] === undefined) return 'manual';
  return reader.oneOf(
    raw,
    'abilityMethod',
    '"rules.abilityMethod"',
    ABILITY_METHODS,
    'manual',
  );
}

/** rule preferences have schema defaults, so an absent key takes its default. */
function readBooleanOrDefault(
  reader: CharacterReader,
  raw: Record<string, unknown>,
  key: string,
  label: string,
  fallback: boolean,
): boolean {
  if (raw[key] === undefined) return fallback;
  return reader.boolean(raw, key, label);
}

function readAbility(reader: CharacterReader, raw: Record<string, unknown>): CharacterAbility {
  return {
    ability: reader.oneOf(raw, 'ability', '"abilities.ability"', ABILITY_CODES, 'STR'),
    base: reader.integer(raw, 'base', '"abilities.base"', 10),
    proficient: reader.boolean(raw, 'proficient', '"abilities.proficient"'),
  };
}

function readBackgroundAsi(
  reader: CharacterReader,
  raw: Record<string, unknown>,
): CharacterBackgroundAsi {
  return {
    ability: reader.oneOf(raw, 'ability', '"backgroundAsi.ability"', ABILITY_CODES, 'STR'),
    bonus: reader.integer(raw, 'bonus', '"backgroundAsi.bonus"', 1),
  };
}

function readSkill(reader: CharacterReader, raw: Record<string, unknown>): CharacterSkill {
  return {
    skill: reader.requiredString(raw, 'skill', '"skills.skill"'),
    proficient: reader.boolean(raw, 'proficient', '"skills.proficient"'),
  };
}

function readTool(reader: CharacterReader, raw: Record<string, unknown>): CharacterTool {
  return {
    tool: reader.requiredString(raw, 'tool', '"tools.tool"'),
    proficient: reader.boolean(raw, 'proficient', '"tools.proficient"'),
  };
}

function readLanguage(reader: CharacterReader, raw: Record<string, unknown>): CharacterLanguage {
  return {
    language: reader.requiredString(raw, 'language', '"languages.language"'),
  };
}

function readClass(reader: CharacterReader, raw: Record<string, unknown>): CharacterClass {
  return {
    class: reader.requiredString(raw, 'class', '"classes.class"'),
    level: reader.integer(raw, 'level', '"classes.level"', 1),
    subclass: reader.nullableString(raw, 'subclass', '"classes.subclass"'),
  };
}

function readGrantPick(
  reader: CharacterReader,
  raw: Record<string, unknown>,
): CharacterGrantPick {
  return {
    class: reader.requiredString(raw, 'class', '"grantPicks.class"'),
    level: reader.integer(raw, 'level', '"grantPicks.level"', 1),
    kind: reader.requiredString(raw, 'kind', '"grantPicks.kind"'),
    pickNo: reader.integer(raw, 'pickNo', '"grantPicks.pickNo"', 1),
    feat: reader.nullableString(raw, 'feat', '"grantPicks.feat"'),
    item: reader.nullableString(raw, 'item', '"grantPicks.item"'),
  };
}

function readAsiBonus(reader: CharacterReader, raw: Record<string, unknown>): CharacterAsiBonus {
  return {
    class: reader.requiredString(raw, 'class', '"asiBonuses.class"'),
    level: reader.integer(raw, 'level', '"asiBonuses.level"', 1),
    pickNo: reader.integer(raw, 'pickNo', '"asiBonuses.pickNo"', 1),
    ability: reader.oneOf(raw, 'ability', '"asiBonuses.ability"', ABILITY_CODES, 'STR'),
    bonus: reader.integer(raw, 'bonus', '"asiBonuses.bonus"', 1),
  };
}

function readOriginFeat(
  reader: CharacterReader,
  raw: Record<string, unknown>,
): CharacterOriginFeat {
  return {
    feat: reader.requiredString(raw, 'feat', '"originFeats.feat"'),
    origin: reader.oneOf(raw, 'origin', '"originFeats.origin"', ORIGINS, 'background'),
  };
}

function readEpicBoon(reader: CharacterReader, raw: Record<string, unknown>): CharacterEpicBoon {
  return {
    feat: reader.requiredString(raw, 'feat', '"epicBoons.feat"'),
    thresholdXp: reader.integerOrNull(raw, 'thresholdXp', '"epicBoons.thresholdXp"'),
  };
}

function readGrantedSpell(
  reader: CharacterReader,
  raw: Record<string, unknown>,
): CharacterGrantedSpell {
  return {
    feature: reader.requiredString(raw, 'feature', '"grantedSpells.feature"'),
    spell: reader.requiredString(raw, 'spell', '"grantedSpells.spell"'),
  };
}

function readSpell(reader: CharacterReader, raw: Record<string, unknown>): CharacterSpell {
  return {
    spell: reader.requiredString(raw, 'spell', '"spells.spell"'),
    class: reader.requiredString(raw, 'class', '"spells.class"'),
    prepared: reader.boolean(raw, 'prepared', '"spells.prepared"'),
  };
}

function readCantrip(reader: CharacterReader, raw: Record<string, unknown>): CharacterCantrip {
  return {
    spell: reader.requiredString(raw, 'spell', '"cantrips.spell"'),
    class: reader.requiredString(raw, 'class', '"cantrips.class"'),
  };
}

function readItem(reader: CharacterReader, raw: Record<string, unknown>): CharacterItem {
  return {
    item: reader.requiredString(raw, 'item', '"items.item"'),
    quantity: reader.integer(raw, 'quantity', '"items.quantity"', 1),
    equipped: reader.boolean(raw, 'equipped', '"items.equipped"'),
    attuned: reader.boolean(raw, 'attuned', '"items.attuned"'),
  };
}

function readCondition(reader: CharacterReader, raw: Record<string, unknown>): CharacterCondition {
  return {
    condition: reader.requiredString(raw, 'condition', '"conditions.condition"'),
    remainingRounds: reader.integerOrNull(raw, 'remainingRounds', '"conditions.remainingRounds"'),
    severity: reader.integer(raw, 'severity', '"conditions.severity"', 1),
  };
}

function readEffect(reader: CharacterReader, raw: Record<string, unknown>): CharacterEffectUses {
  return {
    effect: reader.requiredString(raw, 'effect', '"effects.effect"'),
    usesSpent: reader.integer(raw, 'usesSpent', '"effects.usesSpent"', 0),
    shortRestGeneration: reader.integer(
      raw,
      'shortRestGeneration',
      '"effects.shortRestGeneration"',
      0,
    ),
    longRestGeneration: reader.integer(
      raw,
      'longRestGeneration',
      '"effects.longRestGeneration"',
      0,
    ),
  };
}

function readDamageModifier(
  reader: CharacterReader,
  raw: Record<string, unknown>,
): CharacterDamageModifier {
  return {
    damageType: reader.requiredString(raw, 'damageType', '"damageModifiers.damageType"'),
    relation: reader.oneOf(
      raw,
      'relation',
      '"damageModifiers.relation"',
      RELATIONS,
      'resistant',
    ),
    species: reader.nullableString(raw, 'species', '"damageModifiers.species"'),
    variant: reader.nullableString(raw, 'variant', '"damageModifiers.variant"'),
    feature: reader.nullableString(raw, 'feature', '"damageModifiers.feature"'),
    item: reader.nullableString(raw, 'item', '"damageModifiers.item"'),
    conditionsNote: reader.nullableString(
      raw,
      'conditionsNote',
      '"damageModifiers.conditionsNote"',
    ),
  };
}

function readSpellSlotSpend(
  reader: CharacterReader,
  raw: Record<string, unknown>,
): CharacterSpellSlotSpend {
  return {
    class: reader.requiredString(raw, 'class', '"spellSlotSpends.class"'),
    slotLevel: reader.integer(raw, 'slotLevel', '"spellSlotSpends.slotLevel"', 1),
    spent: reader.integer(raw, 'spent', '"spellSlotSpends.spent"', 0),
    shortRestGeneration: reader.integer(
      raw,
      'shortRestGeneration',
      '"spellSlotSpends.shortRestGeneration"',
      0,
    ),
    longRestGeneration: reader.integer(
      raw,
      'longRestGeneration',
      '"spellSlotSpends.longRestGeneration"',
      0,
    ),
  };
}
