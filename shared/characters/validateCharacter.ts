import type { CoinKind, Coins, HitDiceSpent } from '../models/Character';
import { COIN_KINDS } from './coins';
import { isAdvantagePreference, isRollKind, type RollPreferences } from '../models/Advantage';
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
  CharacterFeatureChoice,
  CharacterFeatureChoicePayload,
  CharacterGrantPick,
  CharacterGrantedSpell,
  CharacterItem,
  CharacterLanguage,
  CharacterOriginFeat,
  CharacterPurchase,
  CharacterSkill,
  CharacterSpell,
  CharacterSpellSlotSpend,
  CharacterTool,
  HpType,
  OriginFeatOrigin,
} from '../models/Character';
import { ABILITY_CODES, ABILITY_METHODS } from '../models/Character';
import type { DamageRelation } from '../models/ContentPack';
import { EN, type MessageKey } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import { CharacterValidationError } from './errors';
import { isSheetSection, type SheetShortcuts } from '../models/SheetSection';

type Translate = (message: MessageRef) => string;

const defaultTranslate: Translate = (message) => translate(EN, message);

/** Phase 1 of importing a character: the file's shape, entirely before any
 *  reference lookup or transaction. A missing collection means "none", the
 *  same rule the pack format uses. An unknown key is a warning, not a reason to
 *  lose the user's data. */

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
  'featureChoices',
  'tools',
  'languages',
  'classes',
  'grantPicks',
  'asiBonuses',
  'originFeats',
  'epicBoons',
  'invocations',
  'grantedSpells',
  'spells',
  'cantrips',
  'items',
  'goldCp',
  'coins',
  'startingOptions',
  'purchases',
  'conditions',
  'effects',
  'damageModifiers',
  'spellSlotSpends',
] as const;

const UUID_PATTERN = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function describe(value: unknown, t: Translate): string {
  if (value === null) return t({ key: 'value.null' });
  if (Array.isArray(value)) return t({ key: 'value.array' });
  return typeof value;
}

class CharacterReader {
  readonly problems: string[] = [];
  readonly warnings: string[] = [];

  private readonly data: Record<string, unknown>;

  constructor(
    input: Record<string, unknown>,
    readonly t: Translate = defaultTranslate,
  ) {
    this.data = input;
  }

  /** The display noun a message names, so the sentence is catalogue text while
   *  a JSON path stays an identifier. */
  label(key: MessageKey): string {
    return this.t({ key });
  }

  warn(message: string): void {
    this.warnings.push(message);
  }

  /** A required object; a missing or wrong value is one problem, and the
   *  caller receives an empty object so the shape checks below stay simple. */
  object(key: string, required = true): Record<string, unknown> {
    const value = this.data[key];
    if (value === undefined && !required) return {};
    if (!isObject(value)) {
      this.problems.push(
        this.t({
          key: 'problem.validation.object',
          values: { key, type: describe(value, this.t) },
        }),
      );
      return {};
    }
    return value;
  }

  string(source: Record<string, unknown>, key: string, label: string): string {
    const value = source[key];
    if (typeof value !== 'string') {
      this.problems.push(
        this.t({
          key: 'problem.validation.string',
          values: { label, type: describe(value, this.t) },
        }),
      );
      return '';
    }
    return value;
  }

  requiredString(source: Record<string, unknown>, key: string, label: string): string {
    const value = this.string(source, key, label);
    if (value.trim() === '') {
      this.problems.push(
        this.t({ key: 'problem.validation.empty', values: { label } }),
      );
    }
    return value;
  }

  nullableString(source: Record<string, unknown>, key: string, label: string): string | null {
    const value = source[key];
    if (value === undefined || value === null) return null;
    if (typeof value !== 'string') {
      this.problems.push(
        this.t({
          key: 'problem.validation.stringOrNull',
          values: { label, type: describe(value, this.t) },
        }),
      );
      return null;
    }
    return value;
  }

  boolean(source: Record<string, unknown>, key: string, label: string): boolean {
    const value = source[key];
    if (typeof value !== 'boolean') {
      this.problems.push(
        this.t({
          key: 'problem.validation.boolean',
          values: { label, type: describe(value, this.t) },
        }),
      );
      return false;
    }
    return value;
  }

  integer(source: Record<string, unknown>, key: string, label: string, fallback: number): number {
    const value = source[key];
    if (typeof value !== 'number' || !Number.isInteger(value)) {
      this.problems.push(
        this.t({
          key: 'problem.validation.integer',
          values: { label, type: describe(value, this.t) },
        }),
      );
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
      this.problems.push(
        this.t({
          key: 'problem.validation.integerOrNull',
          values: { label, type: describe(value, this.t) },
        }),
      );
      return null;
    }
    return value;
  }

  strings(key: string, label: string): string[] {
    const value = this.data[key];
    if (value === undefined) return [];
    if (!Array.isArray(value)) {
      this.problems.push(
        this.t({
          key: 'problem.validation.array',
          values: { key, label, type: describe(value, this.t) },
        }),
      );
      return [];
    }
    const result: string[] = [];
    value.forEach((entry, index) => {
      if (typeof entry !== 'string' || entry.trim() === '') {
        this.problems.push(
          this.t({
            key: 'problem.validation.nonEmptyString',
            values: { key, index },
          }),
        );
        return;
      }
      result.push(entry);
    });
    return result;
  }

  rows(key: string, label: string): Record<string, unknown>[] {
    const value = this.data[key];
    if (value === undefined) return [];
    if (!Array.isArray(value)) {
      this.problems.push(
        this.t({
          key: 'problem.validation.array',
          values: { key, label, type: describe(value, this.t) },
        }),
      );
      return [];
    }
    const rows: Record<string, unknown>[] = [];
    value.forEach((row, index) => {
      if (!isObject(row)) {
        this.problems.push(
          this.t({
            key: 'problem.validation.objectRow',
            values: { key, index, type: describe(row, this.t) },
          }),
        );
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
      this.problems.push(
        this.t({
          key: 'problem.validation.oneOf',
          values: {
            label,
            allowed: allowed.join(', '),
            value: JSON.stringify(value),
          },
        }),
      );
      return fallback;
    }
    return value as T;
  }
}

/** Packs own these values; the file names them by code. */
const RELATIONS: readonly DamageRelation[] = ['resistant', 'immune', 'vulnerable'];
const ORIGINS: readonly OriginFeatOrigin[] = ['background', 'species'];
const HP_TYPES: readonly HpType[] = ['fixed', 'rolled'];

export interface CharacterStructureResult {
  character: Character;
  warnings: string[];
}

export function validateCharacterStructure(
  input: unknown,
  t: Translate = defaultTranslate,
): CharacterStructureResult {
  if (!isObject(input)) {
    throw new CharacterValidationError([
      t({
        key: 'problem.validation.notObject',
        values: { type: describe(input, t) },
      }),
    ]);
  }
  if (input['format'] !== 'ember-codex.character') {
    throw new CharacterValidationError([
      t({
        key: 'problem.validation.format',
        values: { value: JSON.stringify(input['format']) },
      }),
    ]);
  }
  const warnings: string[] = [];
  const formatVersion = input['formatVersion'];
  if (typeof formatVersion !== 'number') {
    throw new CharacterValidationError([
      t({
        key: 'problem.validation.formatVersion',
        values: { value: JSON.stringify(formatVersion) },
      }),
    ]);
  }
  if (formatVersion !== 1) {
    warnings.push(
      t({
        key: 'problem.validation.oldFormat',
        values: { version: formatVersion },
      }),
    );
  }

  for (const key of Object.keys(input)) {
    if (key !== 'format' && key !== 'formatVersion' && key !== 'character') {
      warnings.push(
        t({ key: 'problem.validation.unknownTopLevel', values: { key } }),
      );
    }
  }

  const raw = input['character'];
  if (!isObject(raw)) {
    throw new CharacterValidationError([
      t({
        key: 'problem.validation.character',
        values: { type: describe(raw, t) },
      }),
    ]);
  }
  const reader = new CharacterReader(raw, t);
  for (const key of Object.keys(raw)) {
    if (!(CHARACTER_KEYS as readonly string[]).includes(key)) {
      reader.warn(
        t({ key: 'problem.validation.unknownCharacter', values: { key } }),
      );
    }
  }

  const character = readCharacter(reader, raw);
  if (reader.problems.length > 0) throw new CharacterValidationError(reader.problems);
  return { character, warnings: [...warnings, ...reader.warnings] };
}

function readCharacter(reader: CharacterReader, raw: Record<string, unknown>): Character {
  const uuid = reader.requiredString(raw, 'uuid', reader.label('field.uuid'));
  if (uuid !== '' && !UUID_PATTERN.test(uuid)) {
    reader.problems.push(
      reader.t({ key: 'problem.validation.uuid', values: { uuid } }),
    );
  }

  return {
    uuid,
    name: reader.requiredString(raw, 'name', reader.label('field.name')),
    image: readImage(reader, reader.object('image', false)),
    species: reader.requiredString(raw, 'species', reader.label('field.speciesRef')),
    variant: reader.nullableString(raw, 'variant', reader.label('field.variantRef')),
    background: reader.requiredString(raw, 'background', reader.label('field.backgroundRef')),
    experiencePoints: readExperiencePoints(reader, raw),
    hp: readHp(reader, reader.object('hp')),
    inspiration: reader.boolean(raw, 'inspiration', reader.label('field.inspiration')),
    rests: readRests(reader, reader.object('rests', false)),
    identity: readIdentity(reader, reader.object('identity', false)),
    rules: readRules(reader, reader.object('rules', false)),
    abilities: reader
      .rows('abilities', reader.label('field.abilities'))
      .map((row) => readAbility(reader, row)),
    backgroundAsi: reader
      .rows('backgroundAsi', reader.label('field.backgroundAsi'))
      .map((row) => readBackgroundAsi(reader, row)),
    skills: reader
      .rows('skills', reader.label('field.skills'))
      .map((row) => readSkill(reader, row)),
    featureChoices: reader
      .rows('featureChoices', reader.label('field.featureChoices'))
      .map((row) => readFeatureChoice(reader, row)),
    tools: reader
      .rows('tools', reader.label('field.tools'))
      .map((row) => readTool(reader, row)),
    languages: reader
      .rows('languages', reader.label('field.languages'))
      .map((row) => readLanguage(reader, row)),
    classes: reader
      .rows('classes', reader.label('field.classes'))
      .map((row) => readClass(reader, row)),
    grantPicks: reader
      .rows('grantPicks', reader.label('field.grantPicks'))
      .map((row) => readGrantPick(reader, row)),
    asiBonuses: reader
      .rows('asiBonuses', reader.label('field.asiBonuses'))
      .map((row) => readAsiBonus(reader, row)),
    originFeats: reader
      .rows('originFeats', reader.label('field.originFeats'))
      .map((row) => readOriginFeat(reader, row)),
    epicBoons: reader
      .rows('epicBoons', reader.label('field.epicBoons'))
      .map((row) => readEpicBoon(reader, row)),
    invocations: reader.strings('invocations', reader.label('field.invocations')),
    grantedSpells: reader
      .rows('grantedSpells', reader.label('field.grantedSpells'))
      .map((row) => readGrantedSpell(reader, row)),
    spells: reader
      .rows('spells', reader.label('field.spells'))
      .map((row) => readSpell(reader, row)),
    cantrips: reader
      .rows('cantrips', reader.label('field.cantrips'))
      .map((row) => readCantrip(reader, row)),
    items: reader
      .rows('items', reader.label('field.items'))
      .map((row) => readItem(reader, row)),
    goldCp: reader.integer(raw, 'goldCp', '"goldCp"', 0),
    ...readCoins(reader, raw),
    startingOptions: reader.strings(
      'startingOptions',
      reader.label('field.startingOptions'),
    ),
    purchases: reader
      .rows('purchases', reader.label('field.purchases'))
      .map((row) => readPurchase(reader, row)),
    conditions: reader
      .rows('conditions', reader.label('field.conditions'))
      .map((row) => readCondition(reader, row)),
    effects: reader
      .rows('effects', reader.label('field.effects'))
      .map((row) => readEffect(reader, row)),
    damageModifiers: reader
      .rows('damageModifiers', reader.label('field.damageModifiers'))
      .map((row) => readDamageModifier(reader, row)),
    spellSlotSpends: reader
      .rows('spellSlotSpends', reader.label('field.spellSlotSpends'))
      .map((row) => readSpellSlotSpend(reader, row)),
  };
}

function readImage(reader: CharacterReader, raw: Record<string, unknown>): Character['image'] {
  return {
    src: reader.nullableString(raw, 'src', '"image.src"'),
    altText: reader.nullableString(raw, 'altText', '"image.altText"'),
  };
}

function readCoins(reader: CharacterReader, raw: Record<string, unknown>): { coins?: Coins } {
  if (raw['coins'] === undefined) return {};
  const coins = reader.object('coins');
  const count = (kind: CoinKind) => [kind, reader.integer(coins, kind, `"coins.${kind}"`, 0)];
  return { coins: Object.fromEntries(COIN_KINDS.map(count)) as Coins };
}

function readHp(reader: CharacterReader, raw: Record<string, unknown>): Character['hp'] {
  const hp = {
    max: reader.integer(raw, 'max', '"hp.max"', 1),
    current: reader.integer(raw, 'current', '"hp.current"', 0),
    temp: reader.integer(raw, 'temp', '"hp.temp"', 0),
  };
  // Files written before a field existed carry none.
  let read: Character['hp'] = hp;
  if (raw['maxBonus'] !== undefined) {
    read = { ...read, maxBonus: reader.integer(raw, 'maxBonus', '"hp.maxBonus"', 0) };
  }
  if (isObject(raw['hitDiceSpent'])) {
    read = { ...read, hitDiceSpent: readHitDiceSpent(reader, raw['hitDiceSpent']) };
  }
  return read;
}

function readHitDiceSpent(reader: CharacterReader, raw: Record<string, unknown>): HitDiceSpent {
  const spent: HitDiceSpent = {};
  for (const sides of [6, 8, 10, 12] as const) {
    if (raw[String(sides)] === undefined) continue;
    spent[sides] = reader.integer(raw, String(sides), `"hp.hitDiceSpent.${sides}"`, 0);
  }
  return spent;
}

function readExperiencePoints(
  reader: CharacterReader,
  raw: Record<string, unknown>,
): number | null {
  if (raw['experiencePoints'] === undefined) return 0;
  return reader.integerOrNull(
    raw,
    'experiencePoints',
    reader.label('field.experiencePoints'),
  );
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
    strictRules: readBooleanOrDefault(reader, raw, 'strictRules', '"rules.strictRules"', false),
    allowCustomEquipment: readBooleanOrDefault(
      reader,
      raw,
      'allowCustomEquipment',
      '"rules.allowCustomEquipment"',
      false,
    ),
    armourClassOverride: reader.integerOrNull(
      raw,
      'armourClassOverride',
      '"rules.armourClassOverride"',
    ),
    speedOverride: reader.integerOrNull(raw, 'speedOverride', '"rules.speedOverride"'),
    ...readRollPreferences(raw['rollPreferences']),
    ...readShortcuts(raw['shortcuts']),
  };
}

/** A habit this build does not know falls back to the app default. */
function readRollPreferences(raw: unknown): { rollPreferences?: RollPreferences } {
  if (typeof raw !== 'object' || raw === null) return {};
  const known = Object.entries(raw).filter(
    ([kind, preference]) => isRollKind(kind) && isAdvantagePreference(preference),
  );
  if (known.length === 0) return {};
  return { rollPreferences: Object.fromEntries(known) };
}

/** Anything but two known sections is no choice. */
function readShortcuts(raw: unknown): { shortcuts?: SheetShortcuts } {
  if (!Array.isArray(raw) || raw.length !== 2) return {};
  const [first, second] = raw;
  if (!isSheetSection(first) || !isSheetSection(second)) return {};
  return { shortcuts: [first, second] };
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
    expertise: readBooleanOrDefault(reader, raw, 'expertise', '"skills.expertise"', false),
  };
}

function readFeatureChoice(
  reader: CharacterReader,
  raw: Record<string, unknown>,
): CharacterFeatureChoice {
  return {
    feature: reader.requiredString(raw, 'feature', '"featureChoices.feature"'),
    choiceKey: reader.requiredString(raw, 'choiceKey', '"featureChoices.choiceKey"'),
    pickNo: reader.integer(raw, 'pickNo', '"featureChoices.pickNo"', 1),
    payload: readFeatureChoicePayload(reader, raw['payload']),
  };
}

function readFeatureChoicePayload(
  reader: CharacterReader,
  value: unknown,
): CharacterFeatureChoicePayload {
  if (!isObject(value)) {
    reader.problems.push(
      reader.t({
        key: 'problem.validation.payloadObject',
        values: { type: describe(value, reader.t) },
      }),
    );
    return { valueText: '' };
  }
  const keys = Object.keys(value);
  if (keys.length !== 1) {
    reader.problems.push(reader.t({ key: 'problem.validation.payloadOne' }));
    return { valueText: '' };
  }
  const key = keys[0];
  const payload = value[key];
  if (key === 'ability') {
    const ability = reader.oneOf(
      value,
      'ability',
      '"featureChoices.payload.ability"',
      ABILITY_CODES,
      'STR',
    );
    return { ability };
  }
  if (key === 'valueText') {
    return { valueText: reader.requiredString(value, 'valueText', '"featureChoices.payload.valueText"') };
  }
  if (
    key === 'skill' ||
    key === 'tool' ||
    key === 'language' ||
    key === 'feat' ||
    key === 'spell' ||
    key === 'feature' ||
    key === 'invocation'
  ) {
    const ref = reader.requiredString(value, key, `"featureChoices.payload.${key}"`);
    if (key === 'skill') return { skill: ref };
    if (key === 'tool') return { tool: ref };
    if (key === 'language') return { language: ref };
    if (key === 'feat') return { feat: ref };
    if (key === 'spell') return { spell: ref };
    if (key === 'feature') return { feature: ref };
    return { invocation: ref };
  }
  reader.problems.push(
    reader.t({
      key: 'problem.validation.payloadUnknown',
      values: { key },
    }),
  );
  return { valueText: typeof payload === 'string' ? payload : '' };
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
  const prepared = reader.boolean(raw, 'prepared', '"spells.prepared"');
  const inSpellbook = readBooleanOrDefault(
    reader,
    raw,
    'inSpellbook',
    '"spells.inSpellbook"',
    false,
  );
  return {
    spell: reader.requiredString(raw, 'spell', '"spells.spell"'),
    class: reader.requiredString(raw, 'class', '"spells.class"'),
    prepared,
    inSpellbook,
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
    ...(raw['pact'] === true ? { pact: true } : {}),
  };
}

function readPurchase(
  reader: CharacterReader,
  raw: Record<string, unknown>,
): CharacterPurchase {
  return {
    item: reader.requiredString(raw, 'item', '"purchases.item"'),
    quantity: reader.integer(raw, 'quantity', '"purchases.quantity"', 1),
    costCp: reader.integer(raw, 'costCp', '"purchases.costCp"', 0),
  };
}

function readCondition(reader: CharacterReader, raw: Record<string, unknown>): CharacterCondition {  return {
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
  const pool = raw['pool'];
  const legacyClass = reader.nullableString(raw, 'class', '"spellSlotSpends.class"');
  const spend: CharacterSpellSlotSpend = {
    pool: readPool(reader, pool),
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
  if (legacyClass !== null) spend.legacyClass = legacyClass;
  return spend;
}

function readPool(reader: CharacterReader, value: unknown): 'spellcasting' | 'pact' {
  if (value === undefined) return 'spellcasting';
  if (value === 'spellcasting' || value === 'pact') return value;
  reader.problems.push(
    reader.t({
      key: 'problem.validation.pool',
      values: { value: JSON.stringify(value) },
    }),
  );
  return 'spellcasting';
}
