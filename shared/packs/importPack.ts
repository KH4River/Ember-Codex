import type { DatabasePort, DatabaseStatement } from '../db/DatabasePort';
import { charactersUsing, usagesOfRemovedRows, type Usage } from '../db/repositories/character-usage';
import {
  findPackSource,
  markSuperseded,
  upsertPackSource,
  type PackSourceRow,
} from '../db/repositories/sources';
import { durationRoundsFromProse } from '../characters/combat';
import type {
  PackArmour,
  PackBackground,
  PackClass,
  PackDamageModifierRef,
  ChoiceChange,
  PackEffect,
  PackEffectSpeed,
  PackFeat,
  PackFeature,
  PackFeatureChoice,
  PackFeatureChoiceOption,
  PackFile,
  PackItem,
  PackInvocation,
  PackInvocationChoice,
  PackPremade,
  PackPreparedCount,
  PackAbilityDamage,
  PackSpell,
  PackStartingEquipment,
  PackSubclass,
  PackWeapon,
  PackWeaponRange,
  Ref,
  SenseKind,
  SpeedKind,
} from '../models/ContentPack';
import type {
  PackAbilityAction,
  PackAbilityStep,
  PackResource,
  PackStepDice,
} from '../models/Sheet';
import type { PackDuration } from '../models/ContentPack';
import { defaultTranslate, tableName, type Translate } from './diagnostics';
import {
  CLOSED_TABLES,
  KEYED_TABLES,
  parseReference,
  type ClosedTable,
  type KeyedTable,
  type Resolution,
} from './references';
import { declaredKeys, validatePack } from './validatePack';

/** Writes a pack inside one transaction, updating matched slugs in place so a
 *  character keeps pointing at the same row. Validation has already run. */

export type ImportMode = 'replace' | 'keep-both';

export interface ImportOptions {
  mode?: ImportMode;
  /** The new slug when keeping both. Required for `keep-both` on an installed pack. */
  newSlug?: string;
}

/** One progress frame. `percent` covers the whole import, so the page draws one
 *  determinate bar; the phase names the step that produced it. `rowsWritten`
 *  comes from the session and can lag the bar by one flush. */
export interface ImportProgress {
  phase: string;
  percent: number;
  rowsWritten: number;
}

export type ImportProgressHandler = (progress: ImportProgress) => void;

export interface ImportResult {
  sourceId: number;
  sourceSlug: string;
  warnings: string[];
  /** Rows written per content table. Junction rows count in `rowsWritten` but
   *  not here, so the two numbers answer different questions. */
  counts: ImportCount[];
  rowsWritten: number;
  /** Validation plus the write, so the page can show what the import cost. */
  elapsedMs: number;
}

/** One content table the import wrote. A pack that replaces an installed one
 *  updates most rows and inserts the rest. */
export interface ImportCount {
  table: string;
  inserted: number;
  updated: number;
}

/** Carries every blocker found, so one error can list them all. */
export class PackImportError extends Error {
  constructor(readonly blockers: string[]) {
    super(summariseBlockers(blockers));
    this.name = 'PackImportError';
  }
}

function summariseBlockers(blockers: string[]): string {
  if (blockers.length === 1) return `this pack cannot be imported: ${blockers[0]}`;
  const listed = blockers.map((blocker) => `  - ${blocker}`).join('\n');
  return `this pack cannot be imported, ${blockers.length} blockers:\n${listed}`;
}

function bool(value: boolean): number {
  if (value) return 1;
  return 0;
}

/** One bridge round trip carries at most this many statements. The Capacitor
 *  driver chunks at the same size, so the number is about payload, not
 *  correctness. */
const FLUSH_STATEMENTS = 400;

function rowKey(sourceId: number | null, slug: string): string {
  return `${sourceId === null ? 'global' : sourceId}\u0000${slug}`;
}

function isDelete(sql: string): boolean {
  return sql.trimStart().toUpperCase().startsWith('DELETE FROM');
}

/**
 * Validation is read-only and asks the same small questions for every row (is
 * "fire" a damage type, does this class exist). Remembering one answer per
 * query turns hundreds of bridge calls into a handful without changing what is
 * read. The cache lives only for the validation pass.
 */
class ReadOncePort implements DatabasePort {
  private readonly reads = new Map<string, Promise<unknown>>();

  constructor(private readonly port: DatabasePort) {}

  open(): Promise<void> {
    return this.port.open();
  }

  exec(sql: string): Promise<void> {
    return this.port.exec(sql);
  }

  run(sql: string, params?: readonly unknown[]): Promise<void> {
    return this.port.run(sql, params);
  }

  runMany(statements: readonly DatabaseStatement[]): Promise<void> {
    return this.port.runMany(statements);
  }

  all<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
    return this.read('all', sql, params, () => this.port.all<T>(sql, params));
  }

  get<T>(sql: string, params: readonly unknown[] = []): Promise<T | undefined> {
    return this.read('get', sql, params, () => this.port.get<T>(sql, params));
  }

  close(): Promise<void> {
    return this.port.close();
  }

  private read<T>(
    kind: string,
    sql: string,
    params: readonly unknown[],
    load: () => Promise<T>,
  ): Promise<T> {
    const key = `${kind}\u0000${sql}\u0000${JSON.stringify(params)}`;
    const cached = this.reads.get(key);
    if (cached !== undefined) return cached as Promise<T>;

    const read = load();
    this.reads.set(key, read);
    return read;
  }
}

/**
 * The importer's view of the port. Writes are queued and carried in batches,
 * and the lookups the import repeats thousands of times (row ids, closed
 * vocabulary, source ids) are read once and cached. A read flushes first, so it
 * sees every write queued before it and nothing else changes underneath.
 *
 * Ids for new rows are assigned from the table's current maximum. A table's
 * rows are all written by this single transaction, so the allocation cannot
 * race; existing rows keep their ids, which is what a character references.
 */
class ImportSession implements DatabasePort {
  /** Called after a batch lands, so the reporter can move inside a long step. */
  onFlush?: () => void;
  private queued: DatabaseStatement[] = [];
  private readonly rowsByTable = new Map<string, Map<string, number>>();
  private readonly insertedRows = new Map<string, number>();
  private readonly updatedRows = new Map<string, number>();
  private writtenRows = 0;
  private readonly nextRowIds = new Map<string, number>();
  private readonly codesByTable = new Map<string, Map<string, number>>();
  private readonly choiceIds = new Map<number, Map<string, number>>();
  private sourceIds?: Map<string, number>;
  private choiceKinds?: Set<string>;
  private damageModifierIds?: Map<string, number>;
  private weaponItems?: Set<number>;
  private armourItems?: Set<number>;
  private ammunitionItems?: Set<number>;
  private sourceId?: number;
  private choicesLoadedForSource = false;
  private skipDeletes = false;
  private startingOptions?: readonly {
    id: number;
    slug: string;
    class_id: number | null;
    background_id: number | null;
  }[];
  private grantSlots?: readonly {
    class_id: number;
    class_level: number;
    grant_kind: string;
  }[];

  constructor(
    private readonly port: DatabasePort,
    /** Every diagnostic this import raises speaks this catalogue. */
    readonly t: Translate,
  ) {}

  open(): Promise<void> {
    return this.port.open();
  }

  close(): Promise<void> {
    return this.port.close();
  }

  async exec(sql: string): Promise<void> {
    await this.flush();
    await this.port.exec(sql);
  }

  async run(sql: string, params: readonly unknown[] = []): Promise<void> {
    if (this.skipDeletes && isDelete(sql)) return;
    this.queued.push({ sql, params });
    await this.flushWhenFull();
  }

  /** A brand-new source owns no child rows, so every child DELETE the import
   *  would issue is a no-op. Dropping them on the first-launch path leaves the
   *  written rows identical and removes thousands of statements. */
  skipChildDeletes(): void {
    this.skipDeletes = true;
  }

  async runMany(statements: readonly DatabaseStatement[]): Promise<void> {
    this.queued.push(...statements);
    await this.flushWhenFull();
  }

  async all<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
    await this.flush();
    return this.port.all<T>(sql, params);
  }

  async get<T>(sql: string, params: readonly unknown[] = []): Promise<T | undefined> {
    await this.flush();
    return this.port.get<T>(sql, params);
  }

  /** Applies everything queued so far, in order. The caller owns the
   *  transaction, so a later ROLLBACK still undoes the whole import. */
  async flush(): Promise<void> {
    while (this.queued.length > 0) {
      const batch = this.queued.splice(0, FLUSH_STATEMENTS);
      for (const statement of batch) {
        if (!isDelete(statement.sql)) this.writtenRows += 1;
      }
      await this.port.runMany(batch);
      this.onFlush?.();
    }
  }

  /** What the transaction wrote, for the completion report. */
  counts(): ImportCount[] {
    const tables = new Set([...this.insertedRows.keys(), ...this.updatedRows.keys()]);
    return [...tables].sort().map((table) => ({
      table,
      inserted: this.insertedRows.get(table) ?? 0,
      updated: this.updatedRows.get(table) ?? 0,
    }));
  }

  get rowsWritten(): number {
    return this.writtenRows;
  }

  private async flushWhenFull(): Promise<void> {
    if (this.queued.length >= FLUSH_STATEMENTS) {
      await this.flush();
    }
  }

  async idOf(
    table: string,
    sourceId: number | null,
    slug: string,
  ): Promise<number | undefined> {
    const rows = await this.rowsFor(table);
    return rows.get(rowKey(sourceId, slug));
  }

  async insertRow(
    table: string,
    sourceId: number,
    slug: string,
    columns: readonly string[],
    values: readonly unknown[],
  ): Promise<number> {
    const id = await this.allocateId(table);
    const allColumns = ['id', 'source_id', 'slug', ...columns];
    const placeholders = allColumns.map(() => '?').join(', ');
    await this.run(
      `INSERT INTO "${table}" (${allColumns.join(', ')}) VALUES (${placeholders})`,
      [id, sourceId, slug, ...values],
    );
    this.insertedRows.set(table, (this.insertedRows.get(table) ?? 0) + 1);
    this.rowsByTable.get(table)?.set(rowKey(sourceId, slug), id);
    return id;
  }

  async updateRow(
    table: string,
    id: number,
    columns: readonly string[],
    values: readonly unknown[],
  ): Promise<void> {
    const assignments = columns.map((column) => `${column} = ?`).join(', ');
    await this.run(`UPDATE "${table}" SET ${assignments} WHERE id = ?`, [...values, id]);
    this.updatedRows.set(table, (this.updatedRows.get(table) ?? 0) + 1);
  }

  forget(table: string, sourceId: number, slug: string): void {
    this.rowsByTable.get(table)?.delete(rowKey(sourceId, slug));
  }

  /** The next id for a table. Read once, then counted in memory. */
  async allocateId(table: string): Promise<number> {
    const known = this.nextRowIds.get(table);
    if (known !== undefined) {
      this.nextRowIds.set(table, known + 1);
      return known;
    }
    await this.flush();
    const row = await this.port.get<{ last: number }>(
      `SELECT COALESCE(MAX(id), 0) AS last FROM "${table}"`,
    );
    const id = (row?.last ?? 0) + 1;
    this.nextRowIds.set(table, id + 1);
    return id;
  }

  /** A closed-vocabulary id by code or slug. The table is small and fixed. */
  async codeId(
    table: string,
    column: string,
    value: string,
  ): Promise<number | undefined> {
    let codes = this.codesByTable.get(table);
    if (codes === undefined) {
      await this.flush();
      const rows = await this.port.all<{ id: number; code: string }>(
        `SELECT id, "${column}" AS code FROM "${table}"`,
      );
      codes = new Map(rows.map((row) => [row.code, row.id]));
      this.codesByTable.set(table, codes);
    }
    return codes.get(value);
  }

  async sourceIdOf(slug: string): Promise<number | undefined> {
    if (this.sourceIds === undefined) {
      await this.flush();
      const rows = await this.port.all<{ id: number; slug: string }>(
        'SELECT id, slug FROM source',
      );
      this.sourceIds = new Map(rows.map((row) => [row.slug, row.id]));
    }
    return this.sourceIds.get(slug);
  }

  rememberSource(slug: string, id: number): void {
    this.sourceIds?.set(slug, id);
  }

  /** The importing pack, so choice lookups can be loaded once for the pack. */
  setSourceId(id: number): void {
    this.sourceId = id;
  }

  /** The reference rules live in references.ts; this is the same order of
   *  lookups against the cached rows instead of the database. */
  async referenceId(
    table: KeyedTable,
    ref: unknown,
    ownSourceId: number | null,
  ): Promise<Resolution> {
    const { source, key } = parseReference(ref);

    if (source !== null) {
      const packId = await this.sourceIdOf(source);
      if (packId === undefined) {
        return { found: false, reason: 'no-such-pack', source, key };
      }
      const id = await this.idOf(table, packId, key);
      if (id !== undefined) return { found: true, id };
      return { found: false, reason: 'no-such-key', source, key };
    }

    if (ownSourceId !== null) {
      const own = await this.idOf(table, ownSourceId, key);
      if (own !== undefined) return { found: true, id: own };
    }
    const global = await this.idOf(table, null, key);
    if (global !== undefined) return { found: true, id: global };
    return { found: false, reason: 'no-such-key', source: null, key };
  }

  async hasChoiceKind(kind: string): Promise<boolean> {
    if (this.choiceKinds === undefined) {
      await this.flush();
      const rows = await this.port.all<{ code: string }>('SELECT code FROM feature_choice_kind');
      this.choiceKinds = new Set(rows.map((row) => row.code));
    }
    return this.choiceKinds.has(kind);
  }

  rememberChoiceKind(kind: string): void {
    this.choiceKinds?.add(kind);
  }

  async choiceId(featureId: number, key: string): Promise<number | undefined> {
    const choices = await this.choicesFor(featureId);
    return choices.get(key);
  }

  async insertChoice(
    featureId: number,
    key: string,
    kind: string,
    choose: number,
    pool: 'class_spell' | 'spellbook' | null = null,
    poolAnyClass = 0,
    minSpellLevel: number | null = null,
    maxSpellLevel: number | null = null,
    abilityBonus: number | null = null,
    abilityMax: number | null = null,
    countBasis: 'level' | 'proficiency' = 'level',
    ritualOnly = 0,
    change: ChoiceChange | null = null,
  ): Promise<number> {
    const id = await this.allocateId('feature_choice');
    await this.run(
      `INSERT INTO feature_choice
         (id, feature_id, choice_key, kind, choose, pool_kind, pool_any_class,
          min_spell_level, max_spell_level, ability_bonus, ability_max,
          count_basis, ritual_only, change_rule)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        featureId,
        key,
        kind,
        choose,
        pool,
        poolAnyClass,
        minSpellLevel,
        maxSpellLevel,
        abilityBonus,
        abilityMax,
        countBasis,
        ritualOnly,
        change,
      ],
    );
    const choices = await this.choicesFor(featureId);
    choices.set(key, id);
    return id;
  }

  /** A feature's choices, read once. On the first look the whole pack's choices
   *  arrive in one query, because features are written before their choices. */
  private async choicesFor(featureId: number): Promise<Map<string, number>> {
    const cached = this.choiceIds.get(featureId);
    if (cached !== undefined) return cached;

    if (this.sourceId !== undefined && !this.choicesLoadedForSource) {
      await this.loadChoicesForSource(this.sourceId);
      const loaded = this.choiceIds.get(featureId);
      if (loaded !== undefined) return loaded;
      const empty = new Map<string, number>();
      this.choiceIds.set(featureId, empty);
      return empty;
    }

    await this.flush();
    const rows = await this.port.all<{ id: number; choice_key: string }>(
      'SELECT id, choice_key FROM feature_choice WHERE feature_id = ?',
      [featureId],
    );
    const choices = new Map(rows.map((row) => [row.choice_key, row.id]));
    this.choiceIds.set(featureId, choices);
    return choices;
  }

  private async loadChoicesForSource(sourceId: number): Promise<void> {
    await this.flush();
    const rows = await this.port.all<{
      id: number;
      feature_id: number;
      choice_key: string;
    }>(
      `SELECT fc.id, fc.feature_id, fc.choice_key
         FROM feature_choice fc
         JOIN feature f ON f.id = fc.feature_id
        WHERE f.source_id = ?`,
      [sourceId],
    );
    for (const row of rows) {
      let choices = this.choiceIds.get(row.feature_id);
      if (choices === undefined) {
        choices = new Map();
        this.choiceIds.set(row.feature_id, choices);
      }
      choices.set(row.choice_key, row.id);
    }
    this.choicesLoadedForSource = true;
  }

  /** The pack's starting packages, read once. */
  async startingOptionsFor(
    classId: number | null,
    backgroundId: number | null,
  ): Promise<readonly { id: number; slug: string }[]> {
    if (this.startingOptions === undefined) {
      await this.flush();
      this.startingOptions = await this.port.all<{
        id: number;
        slug: string;
        class_id: number | null;
        background_id: number | null;
      }>('SELECT id, slug, class_id, background_id FROM starting_equipment_option');
    }
    return this.startingOptions.filter((row) =>
      classId === null ? row.background_id === backgroundId : row.class_id === classId,
    );
  }

  /** One class's grant slots, from a table read once. */
  async grantSlotsFor(classId: number): Promise<readonly { class_level: number; grant_kind: string }[]> {
    if (this.grantSlots === undefined) {
      await this.flush();
      this.grantSlots = await this.port.all<{
        class_id: number;
        class_level: number;
        grant_kind: string;
      }>('SELECT class_id, class_level, grant_kind FROM class_grant_slot');
    }
    return this.grantSlots.filter((row) => row.class_id === classId);
  }

  async damageModifierId(damageTypeId: number, relation: string): Promise<number> {
    if (this.damageModifierIds === undefined) {
      await this.flush();
      const rows = await this.port.all<{
        id: number;
        damage_type_id: number;
        relation: string;
      }>('SELECT id, damage_type_id, relation FROM damage_modifier');
      this.damageModifierIds = new Map(
        rows.map((row) => [`${row.damage_type_id}\u0000${row.relation}`, row.id]),
      );
    }
    const key = `${damageTypeId}\u0000${relation}`;
    const existing = this.damageModifierIds.get(key);
    if (existing !== undefined) return existing;

    const id = await this.allocateId('damage_modifier');
    await this.run(
      'INSERT INTO damage_modifier (id, damage_type_id, relation) VALUES (?, ?, ?)',
      [id, damageTypeId, relation],
    );
    this.damageModifierIds.set(key, id);
    return id;
  }

  async hasWeapon(itemId: number): Promise<boolean> {
    this.weaponItems ??= await this.loadItemIds('SELECT item_id FROM weapon');
    return this.weaponItems.has(itemId);
  }

  rememberWeapon(itemId: number, present: boolean): void {
    this.rememberItem(this.weaponItems, itemId, present);
  }

  async hasArmour(itemId: number): Promise<boolean> {
    this.armourItems ??= await this.loadItemIds('SELECT item_id FROM armour');
    return this.armourItems.has(itemId);
  }

  rememberArmour(itemId: number, present: boolean): void {
    this.rememberItem(this.armourItems, itemId, present);
  }

  async hasAmmunition(itemId: number): Promise<boolean> {
    this.ammunitionItems ??= await this.loadItemIds('SELECT item_id FROM ammunition');
    return this.ammunitionItems.has(itemId);
  }

  rememberAmmunition(itemId: number, present: boolean): void {
    this.rememberItem(this.ammunitionItems, itemId, present);
  }

  private async loadItemIds(sql: string): Promise<Set<number>> {
    await this.flush();
    const rows = await this.port.all<{ item_id: number }>(sql);
    return new Set(rows.map((row) => row.item_id));
  }

  private rememberItem(ids: Set<number> | undefined, itemId: number, present: boolean): void {
    if (ids === undefined) return;
    if (present) {
      ids.add(itemId);
    } else {
      ids.delete(itemId);
    }
  }

  private async rowsFor(table: string): Promise<Map<string, number>> {
    const cached = this.rowsByTable.get(table);
    if (cached !== undefined) return cached;
    await this.flush();
    const rows = await this.port.all<{
      id: number;
      slug: string;
      source_id: number | null;
    }>(`SELECT id, slug, source_id FROM "${table}"`);
    const rowsBySlug = new Map<string, number>();
    let lastId = 0;
    for (const row of rows) {
      rowsBySlug.set(rowKey(row.source_id, row.slug), row.id);
      if (row.id > lastId) lastId = row.id;
    }
    this.rowsByTable.set(table, rowsBySlug);
    // Seed the id allocator from the same read, so a table's first insert does
    // not need a second round trip for MAX(id).
    if (!this.nextRowIds.has(table)) {
      this.nextRowIds.set(table, lastId + 1);
    }
    return rowsBySlug;
  }
}

/** The import reports progress by step, as a percentage of the whole file. It
 *  cannot know the row count before it writes, so the bar advances when a step
 *  completes and `rowsWritten` carries the real work done. */
class ImportProgressReporter {
  private done = 0;
  private phase = '';

  constructor(
    private readonly total: number,
    private readonly rows: () => number,
    private readonly report?: ImportProgressHandler,
  ) {}

  start(phase: string): void {
    this.send(phase, this.percent());
  }

  async step<T>(phase: string, work: () => Promise<T>): Promise<T> {
    this.send(phase, this.percent());
    const value = await work();
    this.done += 1;
    this.send(phase, this.percent());
    return value;
  }

  /** Rows landed inside a step. Without this the bar and the row count move
   *  only when a step ends, and the long ones look dead. */
  tick(): void {
    if (this.phase === '') return;
    this.send(this.phase, this.percent());
  }

  finish(phase: string): void {
    this.done = this.total;
    this.send(phase, 100);
  }

  /** 100 belongs to `finish`. A step total that drifts below the real count
   *  must not fill the bar while work is left, which is what left a seed
   *  sitting at its ceiling with the owner rows still being written. */
  private percent(): number {
    return Math.min(99, Math.round((this.done / this.total) * 100));
  }

  private send(phase: string, percent: number): void {
    if (this.report === undefined) return;
    this.phase = phase;
    this.report({ phase, percent, rowsWritten: this.rows() });
  }
}

/** `writeContent`'s steps, plus the owner write and the removal pass. The
 *  spec fails if a frame reaches 100 before the import commits, so a step added
 *  without this count cannot refill the bar early. */
const IMPORT_STEPS = 18 + 2;

/** Replace keeps the file's key; keep-both needs a different one, chosen by
 *  the user rather than derived, because it appears in shared references. */
async function targetSlugFor(
  port: DatabasePort,
  file: PackFile,
  existing: PackSourceRow | undefined,
  options: ImportOptions,
  t: Translate,
): Promise<string> {
  const mode = options.mode ?? 'replace';
  if (mode === 'replace') return file.source.key;
  if (existing === undefined) return file.source.key;

  const newSlug = options.newSlug?.trim();
  if (!newSlug) {
    throw new PackImportError([
      t({ key: 'pack.import.alreadyInstalled', values: { key: file.source.key } }),
    ]);
  }
  if (newSlug === existing.slug) {
    throw new PackImportError([
      t({ key: 'pack.import.sameKey', values: { slug: existing.slug } }),
    ]);
  }
  if (await findPackSource(port, newSlug)) {
    throw new PackImportError([t({ key: 'pack.import.slugTaken', values: { slug: newSlug } })]);
  }
  return newSlug;
}

interface PackIds {
  skills: Map<string, number>;
  tools: Map<string, number>;
  languages: Map<string, number>;
  conditions: Map<string, number>;
  species: Map<string, number>;
  variants: Map<string, number>;
  backgrounds: Map<string, number>;
  classes: Map<string, number>;
  subclasses: Map<string, number>;
  feats: Map<string, number>;
  features: Map<string, number>;
  spells: Map<string, number>;
  effects: Map<string, number>;
  items: Map<string, number>;
  invocations: Map<string, number>;
  metamagics: Map<string, number>;
  resources: Map<string, number>;
  durations: Map<string, number>;
  actions: Map<string, number>;
  premades: Map<string, number>;
}

function newPackIds(): PackIds {
  return {
    skills: new Map(),
    tools: new Map(),
    languages: new Map(),
    conditions: new Map(),
    species: new Map(),
    variants: new Map(),
    backgrounds: new Map(),
    classes: new Map(),
    subclasses: new Map(),
    feats: new Map(),
    features: new Map(),
    spells: new Map(),
    effects: new Map(),
    items: new Map(),
    invocations: new Map(),
    metamagics: new Map(),
    resources: new Map(),
    durations: new Map(),
    actions: new Map(),
    premades: new Map(),
  };
}

async function findId(
  port: ImportSession,
  table: string,
  sourceId: number,
  slug: string,
): Promise<number | undefined> {
  return port.idOf(table, sourceId, slug);
}

/** The replace loop in one place: a matched slug updates in place, so its id
 *  and every character reference to it survive. */
async function upsert(
  port: ImportSession,
  table: string,
  sourceId: number,
  slug: string,
  columns: readonly string[],
  values: readonly unknown[],
): Promise<number> {
  const existing = await findId(port, table, sourceId, slug);
  if (existing !== undefined) {
    await port.updateRow(table, existing, columns, values);
    return existing;
  }
  return port.insertRow(table, sourceId, slug, columns, values);
}

async function damageSaveId(
  port: ImportSession,
  damage: PackAbilityDamage,
): Promise<number | null> {
  if (damage.save === undefined) return null;
  return requiredCode(port, 'ability', damage.save);
}

async function requiredCode(
  port: ImportSession,
  table: ClosedTable,
  value: string | undefined,
): Promise<number> {
  if (value === undefined) {
    throw new PackImportError([
      port.t({ key: 'pack.import.valueRequired', values: { table: tableName(table, port.t) } }),
    ]);
  }
  const column = CLOSED_TABLES[table];
  const id = await port.codeId(table, column, value);
  if (id === undefined) {
    throw new PackImportError([
      port.t({
        key: 'pack.import.unknownValue',
        values: { value, table: tableName(table, port.t) },
      }),
    ]);
  }
  return id;
}

/** The words the sheet shows for a step: a started effect has a name instead. */
function packStepLabel(step: PackAbilityStep): string | null {
  if (step.kind === 'apply_effect') return step.name ?? null;
  if ('label' in step) return step.label ?? null;
  return null;
}

/** A pack may state the mode, or carry only the older flag. `spell` and
 *  `weapon` both add the proficiency bonus; 023 stores which one. */
function attackProficient(step: PackAbilityStep): boolean {
  if (step.kind !== 'attack') return false;
  if (step.proficiency !== undefined) return step.proficiency !== 'none';
  return step.proficient === true;
}

async function requiredReference(
  port: ImportSession,
  table: KeyedTable,
  value: string,
  sourceId: number,
): Promise<number> {
  const result = await port.referenceId(table, value, sourceId);
  if (result.found) return result.id;
  throw new PackImportError([
    port.t({
      key: 'pack.import.unknownValue',
      values: { value, table: tableName(table, port.t) },
    }),
  ]);
}

type FeatureOwner = 'class_id' | 'subclass_id' | 'species_id' | 'variant_id' | 'background_id';

const FEATURE_OWNERS: readonly FeatureOwner[] = [
  'class_id',
  'subclass_id',
  'species_id',
  'variant_id',
  'background_id',
];

interface FeatureEntry {
  feature: PackFeature;
  owner: FeatureOwner;
  ownerKey: string;
}

function collectFeatures(file: PackFile): FeatureEntry[] {
  const entries: FeatureEntry[] = [];
  const add = (
    features: readonly PackFeature[] | undefined,
    owner: FeatureOwner,
    ownerKey: string,
  ): void => {
    for (const feature of features ?? []) entries.push({ feature, owner, ownerKey });
  };

  for (const species of file.species ?? []) {
    add(species.features, 'species_id', species.key);
    for (const variant of species.variants ?? []) {
      add(variant.features, 'variant_id', variant.key);
    }
  }
  for (const background of file.backgrounds ?? []) {
    add(background.features, 'background_id', background.key);
  }
  for (const classEntry of file.classes ?? []) {
    add(classEntry.features, 'class_id', classEntry.key);
    for (const subclass of classEntry.subclasses ?? []) {
      add(subclass.features, 'subclass_id', subclass.key);
    }
  }
  for (const subclass of file.subclasses ?? []) {
    add(subclass.features, 'subclass_id', subclass.key);
  }
  for (const extension of file.subclassFeatures ?? []) {
    add(extension.features, 'subclass_id', extension.subclass);
  }
  return entries;
}

/** A named option carries its own effects, pools and actions, at any depth. */
function withOptions(entry: FeatureEntry): FeatureEntry[] {
  const options = (entry.feature.options ?? []).map((feature) => ({ ...entry, feature }));
  return [entry, ...options.flatMap(withOptions)];
}

function collectEffects(file: PackFile, features: readonly FeatureEntry[]): PackEffect[] {
  const effects: PackEffect[] = [];
  for (const effect of file.effects ?? []) effects.push(effect);
  for (const feat of file.feats ?? []) {
    for (const effect of feat.effects ?? []) effects.push(effect);
  }
  for (const { feature } of features.flatMap(withOptions)) {
    for (const effect of feature.effects ?? []) effects.push(effect);
  }
  for (const item of file.items ?? []) {
    for (const effect of item.effects ?? []) effects.push(effect);
  }
  for (const spell of file.spells ?? []) {
    for (const effect of spell.effects ?? []) effects.push(effect);
  }
  for (const invocation of file.invocations ?? []) {
    for (const effect of invocation.effects ?? []) effects.push(effect);
  }
  return effects;
}

function ownerIdFor(entry: FeatureEntry, ids: PackIds): number {
  switch (entry.owner) {
    case 'species_id':
      return ids.species.get(entry.ownerKey)!;
    case 'variant_id':
      return ids.variants.get(entry.ownerKey)!;
    case 'background_id':
      return ids.backgrounds.get(entry.ownerKey)!;
    case 'class_id':
      return ids.classes.get(entry.ownerKey)!;
    case 'subclass_id':
      return ids.subclasses.get(entry.ownerKey)!;
  }
}

async function upsertFeature(
  port: ImportSession,
  sourceId: number,
  feature: PackFeature,
  owner: FeatureOwner,
  ownerId: number,
  parentId: number | null,
): Promise<number> {
  const ownerIds: (number | null)[] = [];
  for (const column of FEATURE_OWNERS) {
    if (column === owner) {
      ownerIds.push(ownerId);
    } else {
      ownerIds.push(null);
    }
  }
  return upsert(
    port,
    'feature',
    sourceId,
    feature.key,
    [
      'name',
      'description',
      'level',
      'parent_feature_id',
      'free_cast',
      'prepared_change',
      ...FEATURE_OWNERS,
    ],
    [
      feature.name,
      feature.description,
      feature.level,
      parentId,
      feature.freeCast ?? null,
      feature.preparedChange ?? null,
      ...ownerIds,
    ],
  );
}

/** A subclass another pack declares gets this pack's features: its id is
 *  known by the ref the pack names it with. */
async function findExtendedSubclasses(
  port: ImportSession,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
): Promise<void> {
  for (const extension of file.subclassFeatures ?? []) {
    const id = await requiredReference(port, 'subclass', extension.subclass, sourceId);
    ids.subclasses.set(extension.subclass, id);
  }
}

async function writeContent(
  port: ImportSession,
  file: PackFile,
  sourceId: number,
  features: readonly FeatureEntry[],
  effects: readonly PackEffect[],
  progress: ImportProgressReporter,
): Promise<PackIds> {
  const ids = newPackIds();
  const { t } = port;

  await progress.step(t({ key: 'pack.progress.vocabulary' }), () =>
    writeVocabulary(port, file, sourceId, ids),
  );
  await progress.step(t({ key: 'pack.progress.origins' }), () =>
    writeOrigins(port, file, sourceId, ids),
  );
  await progress.step(t({ key: 'pack.progress.classes' }), () =>
    writeClasses(port, file, sourceId, ids),
  );
  await progress.step(t({ key: 'pack.progress.classes' }), () =>
    findExtendedSubclasses(port, file, sourceId, ids),
  );
  await progress.step(t({ key: 'pack.progress.feats' }), () =>
    writeFeats(port, file, sourceId, ids),
  );
  await progress.step(t({ key: 'pack.progress.invocations' }), () =>
    writeInvocations(port, file, sourceId, ids),
  );
  await progress.step(t({ key: 'pack.progress.features' }), () =>
    writeFeatures(port, sourceId, ids, features),
  );
  await progress.step(t({ key: 'pack.progress.resources' }), () =>
    writeResources(port, file, sourceId, ids, features),
  );
  await progress.step(t({ key: 'pack.progress.freeCasts' }), () =>
    writeFeatureFreeCastResource(port, file, sourceId, ids),
  );
  await progress.step(t({ key: 'pack.progress.metamagics' }), () =>
    writeMetamagics(port, file, sourceId, ids),
  );
  await progress.step(t({ key: 'pack.progress.featureChoices' }), () =>
    writeFeatureChoices(port, sourceId, ids, features),
  );
  await progress.step(t({ key: 'pack.progress.backgroundTools' }), () =>
    writeBackgroundToolChoices(port, file, sourceId, ids),
  );
  await progress.step(t({ key: 'pack.progress.spells' }), () =>
    writeSpells(port, file, sourceId, ids),
  );
  await progress.step(t({ key: 'pack.progress.freeCasts' }), () =>
    writeFeatureFreeSpells(port, file, sourceId, ids),
  );
  await progress.step(t({ key: 'pack.progress.effects' }), () =>
    writeEffects(port, sourceId, ids, effects),
  );
  await progress.step(t({ key: 'pack.progress.items' }), () =>
    writeItems(port, file, sourceId, ids),
  );
  await progress.step(t({ key: 'pack.progress.actions' }), () =>
    writeActions(port, file, sourceId, ids, features),
  );
  await progress.step(t({ key: 'pack.progress.startingEquipment' }), () =>
    writeStartingEquipment(port, file, sourceId, ids),
  );
  await progress.step(t({ key: 'pack.progress.premades' }), () =>
    writePremades(port, file, sourceId, ids),
  );

  return ids;
}

async function writeVocabulary(
  port: ImportSession,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
): Promise<void> {
  for (const skill of file.skills ?? []) {
    const abilityId = await requiredCode(port, 'ability', skill.ability);
    ids.skills.set(
      skill.key,
      await upsert(port, 'skill', sourceId, skill.key, ['name', 'ability_id'], [
        skill.name,
        abilityId,
      ]),
    );
  }

  for (const tool of file.tools ?? []) {
    ids.tools.set(
      tool.key,
      await upsert(port, 'tool', sourceId, tool.key, ['name', 'is_artisan'], [
        tool.name,
        bool(tool.isArtisan),
      ]),
    );
  }

  for (const language of file.languages ?? []) {
    ids.languages.set(
      language.key,
      await upsert(port, 'language', sourceId, language.key, ['name'], [language.name]),
    );
  }

  for (const condition of file.conditions ?? []) {
    ids.conditions.set(
      condition.key,
      await upsert(port, 'condition', sourceId, condition.key, ['name', 'description'], [
        condition.name,
        condition.description ?? null,
      ]),
    );
  }
}

async function writeOrigins(
  port: ImportSession,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
): Promise<void> {
  for (const species of file.species ?? []) {
    ids.species.set(
      species.key,
      await upsert(port, 'species', sourceId, species.key, ['name', 'size', 'speed'], [
        species.name,
        species.size,
        species.speed,
      ]),
    );
  }

  for (const species of file.species ?? []) {
    const speciesId = ids.species.get(species.key)!;
    for (const variant of species.variants ?? []) {
      ids.variants.set(
        variant.key,
        await upsert(
          port,
          'species_variant',
          sourceId,
          variant.key,
          ['species_id', 'variant_kind', 'name'],
          [speciesId, variant.variantKind, variant.name],
        ),
      );
    }
  }

  for (const background of file.backgrounds ?? []) {
    ids.backgrounds.set(
      background.key,
      await upsert(port, 'background', sourceId, background.key, ['name', 'description'], [
        background.name,
        background.description ?? null,
      ]),
    );
  }
}

async function writeClasses(
  port: ImportSession,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
): Promise<void> {
  for (const classEntry of file.classes ?? []) {
    let abilityId: number | null = null;
    if (classEntry.spellcastingAbility !== null) {
      abilityId = await requiredCode(port, 'ability', classEntry.spellcastingAbility);
    }
    ids.classes.set(
      classEntry.key,
      await upsert(
        port,
        'class',
        sourceId,
        classEntry.key,
        [
          'name',
          'hit_die',
          'spellcasting_ability_id',
          'casting_progression',
          'prepared_change',
          'cantrip_change',
        ],
        [
          classEntry.name,
          classEntry.hitDie,
          abilityId,
          classEntry.castingProgression,
          classEntry.preparedChange ?? null,
          classEntry.cantripChange ?? null,
        ],
      ),
    );
  }

  for (const classEntry of file.classes ?? []) {
    const classId = ids.classes.get(classEntry.key)!;
    await port.run('DELETE FROM class_martial_die WHERE class_id = ?', [classId]);    for (const row of classEntry.martialDieByLevel ?? []) {
      await port.run(
        'INSERT INTO class_martial_die (class_id, class_level, die_sides) VALUES (?, ?, ?)',
        [classId, row.level, row.dieSides],
      );
    }
    await port.run('DELETE FROM class_grant_change WHERE class_id = ?', [classId]);
    for (const row of classEntry.grantChanges ?? []) {
      await port.run(
        'INSERT INTO class_grant_change (class_id, grant_kind, change_rule) VALUES (?, ?, ?)',
        [classId, row.kind, row.change],
      );
    }
    await port.run('DELETE FROM class_prepared_pool WHERE class_id = ?', [classId]);
    for (const pool of classEntry.preparedPool ?? []) {
      const seen = new Set<string>();
      for (const ref of pool.classes) {
        if (seen.has(ref)) continue;
        seen.add(ref);
        const poolId =
          ids.classes.get(ref) ?? (await requiredReference(port, 'class', ref, sourceId));
        await port.run(
          `INSERT INTO class_prepared_pool (class_id, class_level, pool_class_id)
           VALUES (?, ?, ?)`,
          [classId, pool.level, poolId],
        );
      }
    }
    for (const subclass of classEntry.subclasses ?? []) {
      let abilityId: number | null = null;
      const ability = subclass.spellcastingAbility ?? null;
      if (ability !== null) {
        abilityId = await requiredCode(port, 'ability', ability);
      }
      ids.subclasses.set(
        subclass.key,
        await upsert(
          port,
          'subclass',
          sourceId,
          subclass.key,
          [
            'class_id',
            'name',
            'unlock_level',
            'recommended_level',
            'spellcasting_ability_id',
            'casting_progression',
          ],
          [
            classId,
            subclass.name,
            subclass.unlockLevel,
            subclass.recommendedLevel ?? null,
            abilityId,
            subclass.castingProgression ?? 'none',
          ],
        ),
      );
    }
  }

  // A subclass for a class another pack declares: the class ref may be a bare
  // key of this pack or `other-pack/class`.
  for (const subclass of file.subclasses ?? []) {
    const classId = await requiredReference(port, 'class', subclass.class, sourceId);
    let abilityId: number | null = null;
    const ability = subclass.spellcastingAbility ?? null;
    if (ability !== null) {
      abilityId = await requiredCode(port, 'ability', ability);
    }
    ids.subclasses.set(
      subclass.key,
      await upsert(
        port,
        'subclass',
        sourceId,
        subclass.key,
        [
          'class_id',
          'name',
          'unlock_level',
          'recommended_level',
          'spellcasting_ability_id',
          'casting_progression',
        ],
        [
          classId,
          subclass.name,
          subclass.unlockLevel,
          subclass.recommendedLevel ?? null,
          abilityId,
          subclass.castingProgression ?? 'none',
        ],
      ),
    );
  }
}

async function writeFeats(
  port: ImportSession,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
): Promise<void> {
  for (const feat of file.feats ?? []) {
    const categoryId = await requiredCode(port, 'feat_category', feat.category);
    ids.feats.set(
      feat.key,
      await upsert(
        port,
        'feat',
        sourceId,
        feat.key,
        ['name', 'description', 'category_id', 'min_level', 'repeatable', 'prereq_text'],
        [
          feat.name,
          feat.description,
          categoryId,
          feat.minLevel ?? null,
          bool(feat.repeatable ?? false),
          feat.prereqText ?? null,
        ],
      ),
    );
  }
}

async function writeInvocations(
  port: ImportSession,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
): Promise<void> {
  for (const invocation of file.invocations ?? []) {
    ids.invocations.set(
      invocation.key,
      await upsert(
        port,
        'invocation',
        sourceId,
        invocation.key,
        ['name', 'description', 'min_level', 'repeatable'],
        [
          invocation.name,
          invocation.description,
          invocation.minLevel ?? 1,
          bool(invocation.repeatable ?? false),
        ],
      ),
    );
  }
}

async function writeFeatures(
  port: ImportSession,
  sourceId: number,
  ids: PackIds,
  features: readonly FeatureEntry[],
): Promise<void> {
  const links: FeatureLink[] = [];
  for (const entry of features) {
    const ownerId = ownerIdFor(entry, ids);
    const featureId = await upsertFeature(port, sourceId, entry.feature, entry.owner, ownerId, null);
    ids.features.set(entry.feature.key, featureId);
    links.push({
      featureId,
      replaces: entry.feature.replaces,
      expands: entry.feature.expands,
    });
  }
  for (const entry of features) {
    const parentId = ids.features.get(entry.feature.key)!;
    const ownerId = ownerIdFor(entry, ids);
    for (const option of entry.feature.options ?? []) {
      await writeChildFeature(port, sourceId, ids, option, entry.owner, ownerId, parentId);
    }
  }
  await writeFeatureLinks(port, sourceId, ids, links);
}

/** What one feature replaces and expands, once it has an id. */
interface FeatureLink {
  featureId: number;
  replaces: Ref | undefined;
  expands: Ref | undefined;
}

/** Runs after every feature of the file has an id, so a feature declared
 *  later in the same file resolves. A feature that no longer names a target
 *  has its link cleared. */
async function writeFeatureLinks(
  port: ImportSession,
  sourceId: number,
  ids: PackIds,
  links: readonly FeatureLink[],
): Promise<void> {
  for (const { featureId, replaces, expands } of links) {
    const replacedId = await linkedFeatureId(port, sourceId, ids, replaces);
    const expandedId = await linkedFeatureId(port, sourceId, ids, expands);
    await port.run(
      'UPDATE feature SET replaces_feature_id = ?, expands_feature_id = ? WHERE id = ?',
      [replacedId, expandedId, featureId],
    );
  }
}

async function linkedFeatureId(
  port: ImportSession,
  sourceId: number,
  ids: PackIds,
  target: Ref | undefined,
): Promise<number | null> {
  if (target === undefined) return null;
  return ids.features.get(target) ?? (await requiredReference(port, 'feature', target, sourceId));
}

async function writeChildFeature(
  port: ImportSession,
  sourceId: number,
  ids: PackIds,
  feature: PackFeature,
  owner: FeatureOwner,
  ownerId: number,
  parentId: number,
): Promise<void> {
  const featureId = await upsertFeature(port, sourceId, feature, owner, ownerId, parentId);
  ids.features.set(feature.key, featureId);
  for (const option of feature.options ?? []) {
    await writeChildFeature(port, sourceId, ids, option, owner, ownerId, featureId);
  }
}

async function writeFeatureFreeCastResource(
  port: ImportSession,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
): Promise<void> {
  const visit = async (feature: PackFeature): Promise<void> => {
    const featureId = ids.features.get(feature.key);
    if (featureId !== undefined) {
      const resourceId =
        feature.freeCastResource === undefined
          ? null
          : ids.resources.get(feature.freeCastResource) ??
            (await requiredReference(port, 'resource', feature.freeCastResource, sourceId));
      await port.run('DELETE FROM feature_free_cast_resource WHERE feature_id = ?', [
        featureId,
      ]);
      if (resourceId !== null) {
        await port.run(
          'INSERT INTO feature_free_cast_resource (feature_id, resource_id) VALUES (?, ?)',
          [featureId, resourceId],
        );
      }
    }
    for (const child of feature.options ?? []) await visit(child);
  };
  for (const classEntry of file.classes ?? []) {
    for (const feature of classEntry.features ?? []) await visit(feature);
    for (const subclass of classEntry.subclasses ?? []) {
      for (const feature of subclass.features ?? []) await visit(feature);
    }
  }
  // A species or background trait casts without a slot too (a lineage's
  // innate magic), and every row is owned by the same feature table.
  for (const species of file.species ?? []) {
    for (const feature of species.features ?? []) await visit(feature);
    for (const variant of species.variants ?? []) {
      for (const feature of variant.features ?? []) await visit(feature);
    }
  }
  for (const background of file.backgrounds ?? []) {
    for (const feature of background.features ?? []) await visit(feature);
  }
  for (const feat of file.feats ?? []) {
    await writeFeatFreeSpells(port, sourceId, ids, feat);
    await writeFeatGrantedSpells(port, sourceId, ids, feat);
  }
}

async function writeFeatGrantedSpells(
  port: ImportSession,
  sourceId: number,
  ids: PackIds,
  feat: PackFeat,
): Promise<void> {
  const featId = ids.feats.get(feat.key)!;
  await port.run('DELETE FROM feat_granted_spell WHERE feat_id = ?', [featId]);
  for (const spellRef of feat.grantedSpells ?? []) {
    const spellId = await requiredReference(port, 'spell', spellRef, sourceId);
    await port.run('INSERT INTO feat_granted_spell (feat_id, spell_id) VALUES (?, ?)', [
      featId,
      spellId,
    ]);
  }
}

async function writeFeatFreeSpells(
  port: ImportSession,
  sourceId: number,
  ids: PackIds,
  feat: PackFeat,
): Promise<void> {
  const featId = ids.feats.get(feat.key)!;
  await port.run('UPDATE feat SET free_cast = ? WHERE id = ?', [feat.freeCast ?? null, featId]);
  await port.run('DELETE FROM feat_free_cast_resource WHERE feat_id = ?', [featId]);
  if (feat.freeCastResource !== undefined) {
    await port.run('INSERT INTO feat_free_cast_resource (feat_id, resource_id) VALUES (?, ?)', [
      featId,
      await requiredReference(port, 'resource', feat.freeCastResource, sourceId),
    ]);
  }
  await port.run('DELETE FROM feat_free_cast WHERE feat_id = ?', [featId]);
  for (const free of feat.freeSpells ?? []) {
    const spellId = await requiredReference(port, 'spell', free.spell, sourceId);
    const resourceId =
      free.resource === undefined
        ? null
        : await requiredReference(port, 'resource', free.resource, sourceId);
    await port.run(
      `INSERT INTO feat_free_cast (feat_id, spell_id, interval, resource_id)
       VALUES (?, ?, ?, ?)`,
      [featId, spellId, free.interval, resourceId],
    );
  }
}

async function writeMetamagics(
  port: ImportSession,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
): Promise<void> {
  for (const metamagic of file.metamagics ?? []) {
    const resourceId =
      metamagic.resource === undefined
        ? null
        : await requiredReference(port, 'resource', metamagic.resource, sourceId);
    const id = await upsert(
      port,
      'metamagic',
      sourceId,
      metamagic.key,
      ['name', 'description', 'cost', 'resource_id', 'effect_json'],
      [
        metamagic.name,
        metamagic.description ?? null,
        metamagic.cost,
        resourceId,
        metamagic.effect === undefined ? null : JSON.stringify(metamagic.effect),
      ],
    );
    ids.metamagics.set(metamagic.key, id);
  }
}

async function writeResources(
  port: ImportSession,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
  features: readonly FeatureEntry[],
): Promise<void> {
  let order = 0;
  for (const classEntry of file.classes ?? []) {
    const classId = ids.classes.get(classEntry.key)!;
    for (const resource of classEntry.resources ?? []) {
      order += 1;
      await writeResource(port, sourceId, ids, resource, order, { classId });
    }
  }
  for (const entry of features.flatMap(withOptions)) {
    const featureId = ids.features.get(entry.feature.key)!;
    for (const resource of entry.feature.resources ?? []) {
      order += 1;
      await writeResource(port, sourceId, ids, resource, order, { featureId });
    }
  }
  for (const feat of file.feats ?? []) {
    const featId = ids.feats.get(feat.key)!;
    for (const resource of feat.resources ?? []) {
      order += 1;
      await writeResource(port, sourceId, ids, resource, order, { featId });
    }
  }
  for (const invocation of file.invocations ?? []) {
    const invocationId = ids.invocations.get(invocation.key)!;
    for (const resource of invocation.resources ?? []) {
      order += 1;
      await writeResource(port, sourceId, ids, resource, order, { invocationId });
    }
  }
}

/** The one owner a resource hangs from. */
type ResourceOwner =
  | { classId: number }
  | { featureId: number }
  | { featId: number }
  | { invocationId: number };

async function writeResource(
  port: ImportSession,
  sourceId: number,
  ids: PackIds,
  resource: PackResource,
  order: number,
  owner: ResourceOwner,
): Promise<void> {
  const resourceId = await upsert(
    port,
    'resource',
    sourceId,
    resource.key,
    [
      'name',
      'class_id',
      'feature_id',
      'feat_id',
      'invocation_id',
      'display_order',
      'max_minimum',
      'use_dice',
    ],
    [
      resource.name,
      'classId' in owner ? owner.classId : null,
      'featureId' in owner ? owner.featureId : null,
      'featId' in owner ? owner.featId : null,
      'invocationId' in owner ? owner.invocationId : null,
      order,
      resource.minimum ?? null,
      resource.useDice ?? null,
    ],
  );
  ids.resources.set(resource.key, resourceId);

  await port.run('DELETE FROM resource_max_by_level WHERE resource_id = ?', [resourceId]);
  for (const row of usesByLevel(resource.maxByLevel ?? [])) {
    await port.run(
      `INSERT INTO resource_max_by_level (resource_id, class_level, max_uses)
       VALUES (?, ?, ?)`,
      [resourceId, row.level, row.max],
    );
  }

  await port.run('DELETE FROM resource_max_term WHERE resource_id = ?', [resourceId]);
  for (const [index, term] of resource.max.entries()) {
    const classTermId =
      term.class === undefined ? null : await requiredReference(port, 'class', term.class, sourceId);
    const abilityId =
      term.ability === undefined ? null : await requiredCode(port, 'ability', term.ability);
    await port.run(
      `INSERT INTO resource_max_term
         (resource_id, term_no, kind, amount, multiplier, ability_id, class_id, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        resourceId,
        index + 1,
        term.kind,
        term.amount ?? null,
        term.multiplier ?? 1,
        abilityId,
        classTermId,
        term.note ?? null,
      ],
    );
  }

  await port.run('DELETE FROM resource_recovery WHERE resource_id = ?', [resourceId]);
  await port.run('DELETE FROM resource_recovery_term WHERE resource_id = ?', [resourceId]);
  for (const recovery of resource.recovery) {
    await port.run(
      `INSERT INTO resource_recovery
         (resource_id, event, amount, from_level, rest_dice, up_to)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        resourceId,
        recovery.event,
        recovery.amount ?? null,
        recovery.fromLevel ?? 1,
        recovery.restDice ?? null,
        recovery.upTo ?? null,
      ],
    );
    for (const [index, term] of (recovery.terms ?? []).entries()) {
      const abilityId =
        term.ability === undefined ? null : await requiredCode(port, 'ability', term.ability);
      const classTermId =
        term.class === undefined
          ? null
          : await requiredReference(port, 'class', term.class, sourceId);
      await port.run(
        `INSERT INTO resource_recovery_term
           (resource_id, event, term_no, kind, amount, multiplier, ability_id,
            class_id, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          resourceId,
          recovery.event,
          index + 1,
          term.kind,
          term.amount ?? null,
          term.multiplier ?? 1,
          abilityId,
          classTermId,
          term.note ?? null,
        ],
      );
    }
  }
}

/** One row per owner level. A hand-written pack can repeat a level; the
 *  highest total wins, the same rule the prepared tables use. */
function usesByLevel(
  rows: readonly { level: number; max: number }[],
): readonly { level: number; max: number }[] {
  const best = new Map<number, number>();
  for (const row of rows) {
    const current = best.get(row.level);
    if (current === undefined || row.max > current) best.set(row.level, row.max);
  }
  return [...best.entries()].map(([level, max]) => ({ level, max }));
}

interface ActionOwnerIds {
  featureId: number | null;
  spellId: number | null;
  itemId: number | null;
}

async function writeActions(
  port: ImportSession,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
  features: readonly FeatureEntry[],
): Promise<void> {
  for (const entry of features.flatMap(withOptions)) {
    const featureId = ids.features.get(entry.feature.key)!;
    for (const action of entry.feature.actions ?? []) {
      await writeAction(port, sourceId, ids, action, {
        featureId,
        spellId: null,
        itemId: null,
      });
    }
  }
  for (const spell of file.spells ?? []) {
    const spellId = ids.spells.get(spell.key)!;
    for (const action of spell.actions ?? []) {
      await writeAction(port, sourceId, ids, action, {
        featureId: null,
        spellId,
        itemId: null,
      });
    }
  }
  for (const item of file.items ?? []) {
    const itemId = ids.items.get(item.key)!;
    for (const action of item.actions ?? []) {
      await writeAction(port, sourceId, ids, action, {
        featureId: null,
        spellId: null,
        itemId,
      });
    }
  }
}

async function writeAction(
  port: ImportSession,
  sourceId: number,
  ids: PackIds,
  action: PackAbilityAction,
  owner: ActionOwnerIds,
): Promise<void> {
  const actionId = await upsert(
    port,
    'ability_action',
    sourceId,
    action.key,
    [
      'name',
      'feature_id',
      'spell_id',
      'item_id',
      'activation',
      'note',
      'trigger',
      'once_per',
      'min_level',
      'max_level',
      'invocation_id',
      'while_effect_id',
      'spend_on_success',
      'when_down',
    ],
    [
      action.name,
      owner.featureId,
      owner.spellId,
      owner.itemId,
      action.activation,
      action.note ?? null,
      action.trigger ?? null,
      action.oncePer ?? null,
      action.minLevel ?? null,
      action.maxLevel ?? null,
      action.invocation === undefined
        ? null
        : await requiredReference(port, 'invocation', action.invocation, sourceId),
      action.whileActive === undefined
        ? null
        : await requiredReference(port, 'effect', action.whileActive, sourceId),
      bool(action.spendOnSuccess ?? false),
      bool(action.whenDown ?? false),
    ],
  );
  ids.actions.set(action.key, actionId);

  await port.run('DELETE FROM ability_action_own_save WHERE action_id = ?', [actionId]);
  if (action.ownSave !== undefined) {
    const save = action.ownSave;
    await port.run(
      `INSERT INTO ability_action_own_save (action_id, ability_id, dc, dc_per_use)
       VALUES (?, ?, ?, ?)`,
      [
        actionId,
        await requiredCode(port, 'ability', save.ability),
        save.dc,
        save.dcPerUse ?? 0,
      ],
    );
  }

  await port.run('DELETE FROM ability_action_slot_restore WHERE action_id = ?', [actionId]);
  if (action.slotRestore !== undefined) {
    const restore = action.slotRestore;
    await port.run(
      `INSERT INTO ability_action_slot_restore
         (action_id, pool, budget_kind, budget_class_id, budget_rounding, max_slot_level)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        actionId,
        restore.pool,
        restore.budgetKind,
        restore.class === undefined
          ? null
          : await requiredReference(port, 'class', restore.class, sourceId),
        restore.rounding ?? 'down',
        restore.maxSlotLevel ?? null,
      ],
    );
  }

  await port.run('DELETE FROM ability_action_mitigation WHERE action_id = ?', [actionId]);
  if (action.mitigation !== undefined) {
    const mitigation = action.mitigation;
    await port.run(
      `INSERT INTO ability_action_mitigation
         (action_id, trigger, operation, dice, ability_id, class_id, multiplier)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        actionId,
        mitigation.trigger,
        mitigation.operation,
        mitigation.dice ?? null,
        mitigation.ability === undefined
          ? null
          : await requiredCode(port, 'ability', mitigation.ability),
        mitigation.class === undefined
          ? null
          : await requiredReference(port, 'class', mitigation.class, sourceId),
        mitigation.multiplier ?? 1,
      ],
    );
  }

  await port.run('DELETE FROM ability_action_reroll WHERE action_id = ?', [actionId]);
  if (action.reroll !== undefined) {
    const reroll = action.reroll;
    await port.run(
      `INSERT INTO ability_action_reroll
         (action_id, trigger, bonus_kind, amount, ability_id, class_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        actionId,
        reroll.trigger,
        reroll.bonusKind,
        reroll.amount ?? null,
        reroll.ability === undefined
          ? null
          : await requiredCode(port, 'ability', reroll.ability),
        reroll.class === undefined
          ? null
          : await requiredReference(port, 'class', reroll.class, sourceId),
      ],
    );
  }

  await port.run('DELETE FROM ability_action_cost WHERE action_id = ?', [actionId]);
  for (const [index, cost] of (action.costs ?? []).entries()) {
    await port.run(
      `INSERT INTO ability_action_cost
         (action_id, cost_no, kind, resource_id, slot_level, amount, pool)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        actionId,
        index + 1,
        cost.kind,
        cost.kind === 'resource'
          ? await requiredResource(port, ids, cost.resource, sourceId)
          : null,
        cost.kind === 'spell_slot' ? cost.level : null,
        cost.kind === 'resource' ? cost.amount : cost.amount ?? 1,
        cost.kind === 'spell_slot' ? cost.pool ?? null : null,
      ],
    );
  }

  await port.run('DELETE FROM ability_action_step WHERE action_id = ?', [actionId]);
  for (const [index, step] of (action.steps ?? []).entries()) {
    await writeStep(port, sourceId, ids, actionId, index + 1, step, action.key);
  }
}

async function requiredResource(
  port: ImportSession,
  ids: PackIds,
  ref: string,
  sourceId: number,
): Promise<number | null> {
  const own = ids.resources.get(ref);
  if (own !== undefined) return own;
  return requiredReference(port, 'resource', ref, sourceId);
}

async function writeStep(
  port: ImportSession,
  sourceId: number,
  ids: PackIds,
  actionId: number,
  stepNo: number,
  step: PackAbilityStep,
  actionKey: string,
): Promise<void> {
  let durationId: number | null = null;
  if (step.kind === 'apply_effect' && step.duration !== undefined) {
    durationId = await writeDuration(port, sourceId, ids, step.duration, `${actionKey}-${stepNo}`);
  }
  const ability = 'ability' in step ? await requiredCode(port, 'ability', step.ability) : null;
  const dcAbility =
    step.kind === 'save' && step.dcAbility !== undefined
      ? await requiredCode(port, 'ability', step.dcAbility)
      : null;
  const skill =
    step.kind === 'check' && step.skill !== undefined
      ? await requiredReference(port, 'skill', step.skill, sourceId)
      : null;
  const condition =
    step.kind === 'apply_effect' && step.condition !== undefined
      ? await requiredReference(port, 'condition', step.condition, sourceId)
      : null;
  const effectId =
    step.kind === 'apply_effect' && step.effect !== undefined
      ? await requiredReference(port, 'effect', step.effect, sourceId)
      : null;
  const resource =
    step.kind === 'spend' || step.kind === 'regain'
      ? ids.resources.get(step.resource) ?? null
      : null;
  const amountKind = step.kind === 'regain' ? step.amountKind ?? null : null;
  const amountAbility =
    step.kind === 'regain' && step.amountAbility !== undefined
      ? await requiredCode(port, 'ability', step.amountAbility)
      : null;
  const amountClass =
    step.kind === 'regain' && step.amountClass !== undefined
      ? await requiredReference(port, 'class', step.amountClass, sourceId)
      : null;

  const diceAbility =
    step.kind === 'damage' && step.diceAbility !== undefined
      ? await requiredCode(port, 'ability', step.diceAbility)
      : null;

  const stepId = await port.allocateId('ability_action_step');
  await port.run(
    `INSERT INTO ability_action_step
       (id, action_id, step_no, kind, ability_id, proficient, bonus, label, dc,
        dc_ability_id, skill_id, duration_id, condition_id, effect_id, concentration,
        resource_id, amount, amount_kind, amount_ability_id, amount_class_id, note, text,
        temporary, target, dice_ability_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      stepId,
      actionId,
      stepNo,
      step.kind,
      ability,
      step.kind === 'attack' && attackProficient(step) ? 1 : 0,
      step.kind === 'attack' ? step.bonus ?? 0 : 0,
      packStepLabel(step),
      step.kind === 'save' || step.kind === 'check' ? step.dc ?? null : null,
      dcAbility,
      skill,
      durationId,
      condition,
      effectId,
      step.kind === 'apply_effect' && step.concentration === true ? 1 : 0,
      resource,
      step.kind === 'spend' || step.kind === 'regain' ? step.amount ?? null : null,
      amountKind,
      amountAbility,
      amountClass,
      step.kind === 'apply_effect' ? step.note ?? null : null,
      step.kind === 'note'
        ? step.text
        : step.kind === 'damage' || step.kind === 'heal'
          ? step.dice
          : null,
      bool(step.kind === 'heal' && step.temporary === true),
      step.kind === 'heal' ? step.target ?? null : null,
      diceAbility,
    ],
  );
  for (const row of stepDiceRows(step)) {
    await port.run(
      'INSERT INTO ability_action_step_dice (step_id, owner_level, dice) VALUES (?, ?, ?)',
      [stepId, row.level, row.dice],
    );
  }
  if (step.kind === 'attack') {
    for (const [index, damage] of step.damage.entries()) {
      await port.run(
        `INSERT INTO ability_action_step_damage (step_id, damage_no, dice, damage_type_id)
         VALUES (?, ?, ?, ?)`,
        [
          stepId,
          index + 1,
          damage.dice,
          await requiredCode(port, 'damage_type', damage.type),
        ],
      );
    }
  }
  if (step.kind === 'damage' && step.type !== undefined) {
    await port.run(
      `INSERT INTO ability_action_step_damage (step_id, damage_no, dice, damage_type_id)
       VALUES (?, 1, ?, ?)`,
      [stepId, step.dice, await requiredCode(port, 'damage_type', step.type)],
    );
  }
  if (step.kind === 'damage') {
    for (const [index, type] of (step.types ?? []).entries()) {
      await port.run(
        `INSERT INTO ability_action_step_damage_choice (step_id, choice_no, damage_type_id)
         VALUES (?, ?, ?)`,
        [stepId, index + 1, await requiredCode(port, 'damage_type', type)],
      );
    }
  }
  if ((step.kind === 'heal' || step.kind === 'damage') && step.bonus !== undefined) {
    const bonus = step.bonus;
    const bonusAbility =
      bonus.ability === undefined
        ? null
        : await requiredCode(port, 'ability', bonus.ability);
    const bonusClass =
      bonus.class === undefined
        ? null
        : await requiredReference(port, 'class', bonus.class, sourceId);
    await port.run(
      `INSERT INTO ability_action_step_bonus
         (step_id, kind, amount, ability_id, class_id, multiplier, plus_ability_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        stepId,
        bonus.kind,
        bonus.amount ?? null,
        bonusAbility,
        bonusClass,
        bonus.multiplier ?? 1,
        bonus.plusAbility === undefined
          ? null
          : await requiredCode(port, 'ability', bonus.plusAbility),
      ],
    );
  }
}

/** The dice a step rolls at each level. A note keeps its first dice here too,
 *  because its text column holds the words. */
function stepDiceRows(step: PackAbilityStep): PackStepDice[] {
  if (step.kind === 'damage' || step.kind === 'heal') return step.byLevel ?? [];
  if (step.kind !== 'note' || step.dice === undefined) return [];
  return [{ level: 1, dice: step.dice }, ...(step.byLevel ?? [])];
}

async function writeDuration(
  port: ImportSession,
  sourceId: number,
  ids: PackIds,
  duration: PackDuration,
  key: string,
): Promise<number> {
  const durationId = await upsert(
    port,
    'duration',
    sourceId,
    key,
    ['name', 'kind', 'amount', 'expires_on', 'concentration'],
    [
      key,
      duration.kind,
      duration.amount ?? null,
      duration.expiresOn ?? 'turn_end',
      duration.concentration === true ? 1 : 0,
    ],
  );
  ids.durations.set(key, durationId);
  await port.run('DELETE FROM duration_amount_by_level WHERE duration_id = ?', [durationId]);
  for (const row of duration.amountByLevel ?? []) {
    await port.run(
      `INSERT INTO duration_amount_by_level (duration_id, owner_level, amount)
       VALUES (?, ?, ?)`,
      [durationId, row.level, row.amount],
    );
  }
  return durationId;
}

async function writeFeatureChoices(
  port: ImportSession,
  sourceId: number,
  ids: PackIds,
  features: readonly FeatureEntry[],
): Promise<void> {
  for (const entry of features) {
    await writeOneFeatureChoices(port, sourceId, ids, entry.feature);
    await writeChildChoices(port, sourceId, ids, entry.feature);
  }
}

async function writeChildChoices(
  port: ImportSession,
  sourceId: number,
  ids: PackIds,
  feature: PackFeature,
): Promise<void> {
  for (const option of feature.options ?? []) {
    await writeOneFeatureChoices(port, sourceId, ids, option);
    await writeChildChoices(port, sourceId, ids, option);
  }
}

async function writeOneFeatureChoices(
  port: ImportSession,
  sourceId: number,
  ids: PackIds,
  feature: PackFeature,
): Promise<void> {
  const featureId = ids.features.get(feature.key)!;
  for (const choice of feature.choices ?? []) {
    const kind = choice.kind ?? 'unknown';
    await ensureChoiceKind(port, kind);
    const choiceId = await upsertChoice(port, featureId, choice, kind);
    await writeSpellClass(port, sourceId, 'feature_choice', choiceId, choice.spellClass);
    await writeSpellFilter(port, sourceId, 'feature_choice', choiceId, choice);
    await writeInvocationChoice(port, sourceId, choiceId, choice.invocation);

    await port.run('DELETE FROM feature_choice_count WHERE choice_id = ?', [choiceId]);
    for (const count of choice.counts ?? []) {
      await port.run(
        'INSERT INTO feature_choice_count (choice_id, level, count) VALUES (?, ?, ?)',
        [choiceId, count.level, count.count],
      );
    }

    await port.run('DELETE FROM feature_choice_option WHERE choice_id = ?', [choiceId]);
    let optionNo = 0;
    for (const option of choice.options ?? []) {
      optionNo += 1;
      const column = await choiceOptionColumn(port, sourceId, kind, option);
      const names = ['choice_id', 'option_no', column.name];
      await port.run(
        `INSERT INTO feature_choice_option (${names.join(', ')}) VALUES (?, ?, ?)`,
        [choiceId, optionNo, column.value],
      );
    }
  }

  await writeFeatureTraining(port, featureId, feature);
}

async function ensureChoiceKind(port: ImportSession, kind: string): Promise<void> {
  if (await port.hasChoiceKind(kind)) return;
  await port.run(
    'INSERT INTO feature_choice_kind (code, description) VALUES (?, ?)',
    [kind, 'A choice kind added by a pack'],
  );
  port.rememberChoiceKind(kind);
}

async function upsertChoice(
  port: ImportSession,
  featureId: number,
  choice: PackFeatureChoice,
  kind: string,
): Promise<number> {
  const poolKind = choice.pool === 'any_class' ? 'class_spell' : choice.pool ?? null;
  const poolAnyClass = choice.pool === 'any_class' ? 1 : 0;
  const minSpellLevel = choice.minSpellLevel ?? null;
  const maxSpellLevel = choice.maxSpellLevel ?? null;
  const existing = await port.choiceId(featureId, choice.key);
  if (existing !== undefined) {
    await port.run(
      `UPDATE feature_choice
          SET kind = ?, choose = ?, pool_kind = ?, pool_any_class = ?,
              min_spell_level = ?, max_spell_level = ?, ability_bonus = ?,
              ability_max = ?, count_basis = ?, ritual_only = ?, change_rule = ?
        WHERE id = ?`,
      [
        kind,
        choice.choose ?? 1,
        poolKind,
        poolAnyClass,
        minSpellLevel,
        maxSpellLevel,
        choice.abilityBonus ?? null,
        choice.abilityMax ?? null,
        choice.countBasis ?? 'level',
        bool(choice.ritualOnly ?? false),
        choice.change ?? null,
        existing,
      ],
    );
    return existing;
  }
  return port.insertChoice(
    featureId,
    choice.key,
    kind,
    choice.choose ?? 1,
    poolKind,
    poolAnyClass,
    minSpellLevel,
    maxSpellLevel,
    choice.abilityBonus ?? null,
    choice.abilityMax ?? null,
    choice.countBasis ?? 'level',
    bool(choice.ritualOnly ?? false),
    choice.change ?? null,
  );
}

/** The class a spell choice reads its list from, or none. */
async function writeSpellClass(
  port: ImportSession,
  sourceId: number,
  table: 'feature_choice' | 'feat_choice',
  choiceId: number,
  spellClass: Ref | undefined,
): Promise<void> {
  let classId: number | null = null;
  if (spellClass !== undefined) classId = await requiredReference(port, 'class', spellClass, sourceId);
  await port.run(`UPDATE ${table} SET spell_class_id = ? WHERE id = ?`, [classId, choiceId]);
}

/** The invocation that opens the choice, or none. */
async function writeInvocationChoice(
  port: ImportSession,
  sourceId: number,
  choiceId: number,
  opener: PackInvocationChoice | undefined,
): Promise<void> {
  await port.run('DELETE FROM feature_choice_invocation WHERE choice_id = ?', [choiceId]);
  if (opener === undefined) return;
  await port.run(
    `INSERT INTO feature_choice_invocation
       (choice_id, invocation_id, cantrip_needs, unprepared_only, every_rest)
     VALUES (?, ?, ?, ?, ?)`,
    [
      choiceId,
      await requiredReference(port, 'invocation', opener.ref, sourceId),
      opener.cantripNeeds ?? null,
      bool(opener.unpreparedOnly ?? false),
      bool(opener.everyRest ?? false),
    ],
  );
}

/** The school and the several class lists a spell choice is narrowed to. */
async function writeSpellFilter(
  port: ImportSession,
  sourceId: number,
  table: 'feature_choice' | 'feat_choice',
  choiceId: number,
  choice: PackFeatureChoice,
): Promise<void> {
  await port.run(`UPDATE ${table} SET spell_school = ? WHERE id = ?`, [
    choice.spellSchool ?? null,
    choiceId,
  ]);
  await port.run(`DELETE FROM ${table}_spell_class WHERE choice_id = ?`, [choiceId]);
  for (const spellClass of choice.spellClasses ?? []) {
    await port.run(`INSERT INTO ${table}_spell_class (choice_id, class_id) VALUES (?, ?)`, [
      choiceId,
      await requiredReference(port, 'class', spellClass, sourceId),
    ]);
  }
}

interface ChoiceOptionColumn {
  name: string;
  value: number | string;
}

/** The one payload column a choice option fills. A kind this version does not
 *  know falls back to option_text instead of dropping the pack. */
async function choiceOptionColumn(
  port: ImportSession,
  sourceId: number,
  kind: string,
  option: PackFeatureChoiceOption,
): Promise<ChoiceOptionColumn> {
  if ('text' in option) return { name: 'option_text', value: option.text };
  if ('skill' in option) {
    return { name: 'skill_id', value: await requiredReference(port, 'skill', option.skill, sourceId) };
  }
  if ('tool' in option) {
    return { name: 'tool_id', value: await requiredReference(port, 'tool', option.tool, sourceId) };
  }
  if ('language' in option) {
    return {
      name: 'language_id',
      value: await requiredReference(port, 'language', option.language, sourceId),
    };
  }
  if ('feat' in option) {
    return { name: 'feat_id', value: await requiredReference(port, 'feat', option.feat, sourceId) };
  }
  if ('spell' in option) {
    return { name: 'spell_id', value: await requiredReference(port, 'spell', option.spell, sourceId) };
  }
  if ('ability' in option) {
    return { name: 'ability_id', value: await requiredCode(port, 'ability', option.ability) };
  }
  if ('feature' in option) {
    return {
      name: 'option_feature_id',
      value: await requiredReference(port, 'feature', option.feature, sourceId),
    };
  }
  if ('invocation' in option) {
    return {
      name: 'invocation_id',
      value: await requiredReference(port, 'invocation', option.invocation, sourceId),
    };
  }
  if ('metamagic' in option) {
    return {
      name: 'metamagic_id',
      value: await requiredReference(port, 'metamagic', option.metamagic, sourceId),
    };
  }
  return { name: 'option_text', value: kind };
}

async function writeFeatureTraining(
  port: ImportSession,
  featureId: number,
  feature: PackFeature,
): Promise<void> {
  await port.run('DELETE FROM feature_armour_type WHERE feature_id = ?', [featureId]);
  for (const armourType of feature.armourTypes ?? []) {
    await port.run(
      'INSERT INTO feature_armour_type (feature_id, armour_type) VALUES (?, ?)',
      [featureId, armourType],
    );
  }
  await port.run('DELETE FROM feature_weapon_category WHERE feature_id = ?', [featureId]);
  for (const category of feature.weaponCategories ?? []) {
    await port.run(
      'INSERT INTO feature_weapon_category (feature_id, category) VALUES (?, ?)',
      [featureId, category],
    );
  }
}

async function writeBackgroundToolChoices(
  port: ImportSession,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
): Promise<void> {
  for (const background of file.backgrounds ?? []) {
    const backgroundId = ids.backgrounds.get(background.key)!;
    await port.run('DELETE FROM background_tool_choice WHERE background_id = ?', [backgroundId]);
    if (background.toolChoice === undefined) {
      await port.run('DELETE FROM background_tool_choice_rule WHERE background_id = ?', [backgroundId]);
      continue;
    }
    const existing = await port.get<{ background_id: number }>(
      'SELECT background_id FROM background_tool_choice_rule WHERE background_id = ?',
      [backgroundId],
    );
    if (existing === undefined) {
      await port.run(
        'INSERT INTO background_tool_choice_rule (background_id, choose) VALUES (?, ?)',
        [backgroundId, background.toolChoice.choose],
      );
    } else {
      await port.run(
        'UPDATE background_tool_choice_rule SET choose = ? WHERE background_id = ?',
        [background.toolChoice.choose, backgroundId],
      );
    }
    for (const tool of background.toolChoice.from) {
      const toolId = await requiredReference(port, 'tool', tool, sourceId);
      await port.run(
        'INSERT INTO background_tool_choice (background_id, tool_id) VALUES (?, ?)',
        [backgroundId, toolId],
      );
    }
  }
}

async function writeFeatureFreeSpells(
  port: ImportSession,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
): Promise<void> {
  const visit = async (feature: PackFeature): Promise<void> => {
    const featureId = ids.features.get(feature.key);
    if (featureId !== undefined) {
      await port.run('DELETE FROM spell_free_cast WHERE feature_id = ?', [featureId]);
      for (const free of feature.freeSpells ?? []) {
        const spellId = await requiredReference(port, 'spell', free.spell, sourceId);
        const resourceId =
          free.resource === undefined
            ? null
            : await requiredReference(port, 'resource', free.resource, sourceId);
        await port.run(
          `INSERT INTO spell_free_cast (feature_id, spell_id, interval, resource_id)
           VALUES (?, ?, ?, ?)`,
          [featureId, spellId, free.interval, resourceId],
        );
      }
    }
    for (const child of feature.options ?? []) await visit(child);
  };
  for (const classEntry of file.classes ?? []) {
    for (const feature of classEntry.features ?? []) await visit(feature);
    for (const subclass of classEntry.subclasses ?? []) {
      for (const feature of subclass.features ?? []) await visit(feature);
    }
  }
  // A species or background trait casts without a slot too (a lineage's
  // innate magic), and every row is owned by the same feature table.
  for (const species of file.species ?? []) {
    for (const feature of species.features ?? []) await visit(feature);
    for (const variant of species.variants ?? []) {
      for (const feature of variant.features ?? []) await visit(feature);
    }
  }
  for (const background of file.backgrounds ?? []) {
    for (const feature of background.features ?? []) await visit(feature);
  }
}

async function writeSpells(
  port: ImportSession,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
): Promise<void> {
  for (const spell of file.spells ?? []) {
    ids.spells.set(
      spell.key,
      await upsert(
        port,
        'spell',
        sourceId,
        spell.key,
        [
          'name',
          'spell_level',
          'school',
          'casting_time',
          'spell_range',
          'duration',
          'duration_rounds',
          'concentration',
          'ritual',
          'verbal',
          'somatic',
          'material',
          'material_cost_cp',
          'description',
        ],
        [
          spell.name,
          spell.spellLevel,
          spell.school,
          spell.castingTime,
          spell.spellRange,
          spell.duration,
          durationRoundsFromProse(spell.duration),
          bool(spell.concentration),
          bool(spell.ritual),
          bool(spell.verbal),
          bool(spell.somatic),
          bool(spell.material),
          spell.materialCostCp,
          spell.description ?? null,
        ],
      ),
    );
  }
}

async function writeEffects(
  port: ImportSession,
  sourceId: number,
  ids: PackIds,
  effects: readonly PackEffect[],
): Promise<void> {
  for (const effect of effects) {
    ids.effects.set(
      effect.key,
      await upsert(port, 'effect', sourceId, effect.key, ['name', 'description', 'base_value'], [
        effect.name,
        effect.description ?? null,
        effect.baseValue,
      ]),
    );
  }
}

/** A premade resolves its four references after every parent collection has
 *  been written, so a recipe may point at another installed pack. */
async function writeStartingEquipment(
  port: ImportSession,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
): Promise<void> {
  for (const classEntry of file.classes ?? []) {
    await writeStartingPackages(
      port,
      sourceId,
      ids,
      classEntry.startingEquipment ?? [],
      { classId: ids.classes.get(classEntry.key)!, backgroundId: null },
    );
  }
  for (const background of file.backgrounds ?? []) {
    await writeStartingPackages(
      port,
      sourceId,
      ids,
      background.startingEquipment ?? [],
      { classId: null, backgroundId: ids.backgrounds.get(background.key)! },
    );
  }
}

async function writeStartingPackages(
  port: ImportSession,
  sourceId: number,
  ids: PackIds,
  packages: readonly PackStartingEquipment[],
  owner: { classId: number | null; backgroundId: number | null },
): Promise<void> {
  const keep = new Set(packages.map((entry) => entry.key));
  const existing = await port.startingOptionsFor(owner.classId, owner.backgroundId);
  for (const row of existing) {
    if (keep.has(row.slug)) continue;
    await port.run('DELETE FROM starting_equipment_option WHERE id = ?', [row.id]);
  }

  for (const [index, entry] of packages.entries()) {
    const optionId = await upsertStartingOption(port, sourceId, entry, index + 1, owner);
    await port.run('DELETE FROM starting_equipment_entry WHERE option_id = ?', [optionId]);
    for (const [entryIndex, item] of entry.entries.entries()) {
      await writeStartingEntry(port, sourceId, optionId, entryIndex + 1, item, ids);
    }
  }
}

async function upsertStartingOption(
  port: ImportSession,
  sourceId: number,
  entry: PackStartingEquipment,
  optionNo: number,
  owner: { classId: number | null; backgroundId: number | null },
): Promise<number> {
  return upsert(
    port,
    'starting_equipment_option',
    sourceId,
    entry.key,
    ['name', 'class_id', 'background_id', 'option_no'],
    [entry.name, owner.classId, owner.backgroundId, optionNo],
  );
}

async function writeStartingEntry(
  port: ImportSession,
  sourceId: number,
  optionId: number,
  entryNo: number,
  entry: PackStartingEquipment['entries'][number],
  ids: PackIds,
): Promise<void> {
  if ('item' in entry) {
    await port.run(
      `INSERT INTO starting_equipment_entry (option_id, entry_no, item_id, quantity)
       VALUES (?, ?, ?, ?)`,
      [optionId, entryNo, await requiredReference(port, 'item', entry.item, sourceId), entry.quantity],
    );
    return;
  }
  if ('moneyCp' in entry) {
    await port.run(
      'INSERT INTO starting_equipment_entry (option_id, entry_no, money_cp) VALUES (?, ?, ?)',
      [optionId, entryNo, entry.moneyCp],
    );
    return;
  }
  await port.run(
    'INSERT INTO starting_equipment_entry (option_id, entry_no, choose) VALUES (?, ?, ?)',
    [optionId, entryNo, entry.choose],
  );
  for (const item of entry.from) {
    await port.run(
      `INSERT INTO starting_equipment_choice_option (option_id, entry_no, item_id)
       VALUES (?, ?, ?)`,
      [optionId, entryNo, await requiredReference(port, 'item', item, sourceId)],
    );
  }
}

async function writePremades(
  port: ImportSession,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
): Promise<void> {
  for (const premade of file.premades ?? []) {
    const classId = await requiredReference(port, 'class', premade.class, sourceId);
    const speciesId = await requiredReference(port, 'species', premade.species, sourceId);
    const backgroundId = await requiredReference(
      port,
      'background',
      premade.background,
      sourceId,
    );
    let variantId: number | null = null;
    if (premade.variant !== undefined) {
      variantId = await requiredReference(
        port,
        'species_variant',
        premade.variant,
        sourceId,
      );
      const belongs = await port.get<{ present: number }>(
        'SELECT 1 AS present FROM species_variant WHERE id = ? AND species_id = ?',
        [variantId, speciesId],
      );
      if (belongs === undefined) {
        throw new PackImportError([
          port.t({
            key: 'pack.import.premadeVariant',
            values: {
              key: premade.key,
              variant: premade.variant,
              species: premade.species,
            },
          }),
        ]);
      }
    }
    ids.premades.set(
      premade.key,
      await upsert(
        port,
        'premade',
        sourceId,
        premade.key,
        ['name', 'description', 'class_id', 'species_id', 'variant_id', 'background_id'],
        [
          premade.name,
          premade.description ?? null,
          classId,
          speciesId,
          variantId,
          backgroundId,
        ],
      ),
    );
  }
}

async function writeItems(
  port: ImportSession,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
): Promise<void> {
  for (const item of file.items ?? []) {
    ids.items.set(
      item.key,
      await upsert(
        port,
        'item',
        sourceId,
        item.key,
        ['name', 'weight', 'cost_cp', 'description', 'requires_attunement', 'is_magical_item'],
        [
          item.name,
          item.weight,
          item.costCp,
          item.description ?? null,
          bool(item.requiresAttunement),
          bool(item.isMagicalItem === true),
        ],
      ),
    );
  }
}

async function charactersUsingGrantSlot(
  port: ImportSession,
  classId: number,
  classLevel: number,
  grantKind: string,
): Promise<Usage[]> {
  return charactersUsing(
    port,
    `SELECT c.name AS character
       FROM character_grant_pick p
       JOIN player_character c ON c.id = p.character_id
      WHERE p.class_id = ? AND p.class_level = ? AND p.grant_kind = ?`,
    [classId, classLevel, grantKind],
    'character_grant_pick',
  );
}

async function writeGrants(
  port: ImportSession,
  classEntry: PackClass,
  classId: number,
  blockers: string[],
): Promise<void> {
  const grants = classEntry.grants ?? [];
  const fileKeys = new Set(grants.map((grant) => `${grant.level}:${grant.kind}`));
  const existing = await port.grantSlotsFor(classId);
  const present = new Set(existing.map((slot) => `${slot.class_level}:${slot.grant_kind}`));

  for (const grant of grants) {
    const key = `${grant.level}:${grant.kind}`;
    if (present.has(key)) {
      await port.run(
        `UPDATE class_grant_slot SET opens = ?
          WHERE class_id = ? AND class_level = ? AND grant_kind = ?`,
        [grant.opens, classId, grant.level, grant.kind],
      );
    } else {
      await port.run(
        `INSERT INTO class_grant_slot (class_id, class_level, grant_kind, opens)
         VALUES (?, ?, ?, ?)`,
        [classId, grant.level, grant.kind, grant.opens],
      );
      present.add(key);
    }
  }

  for (const slot of existing) {
    if (fileKeys.has(`${slot.class_level}:${slot.grant_kind}`)) continue;
    const used = await charactersUsingGrantSlot(port, classId, slot.class_level, slot.grant_kind);
    if (used.length === 0) {
      await port.run(
        `DELETE FROM class_grant_slot
          WHERE class_id = ? AND class_level = ? AND grant_kind = ?`,
        [classId, slot.class_level, slot.grant_kind],
      );
      continue;
    }
    for (const usage of used) {
      blockers.push(
        `cannot replace: class "${classEntry.key}" grant "${slot.grant_kind}" at level ${slot.class_level} was removed in this version but is used by character "${usage.character}" (${usage.via})`,
      );
    }
  }
}

async function writeBackgroundSatellites(
  port: ImportSession,
  background: PackBackground,
  ids: PackIds,
  sourceId: number,
): Promise<void> {
  const backgroundId = ids.backgrounds.get(background.key)!;
  if (background.abilities.length !== 3) {
    throw new PackImportError([
      port.t({ key: 'pack.import.backgroundAbilities', values: { key: background.key } }),
    ]);
  }

  await port.run('DELETE FROM background_ability WHERE background_id = ?', [backgroundId]);
  for (const ability of background.abilities) {
    const abilityId = await requiredCode(port, 'ability', ability);
    await port.run('INSERT INTO background_ability (background_id, ability_id) VALUES (?, ?)', [
      backgroundId,
      abilityId,
    ]);
  }

  await port.run('DELETE FROM background_origin_feat WHERE background_id = ?', [backgroundId]);
  for (const featRef of background.originFeats ?? []) {
    const featId = await requiredReference(port, 'feat', featRef, sourceId);
    await port.run('INSERT INTO background_origin_feat (background_id, feat_id) VALUES (?, ?)', [
      backgroundId,
      featId,
    ]);
  }

  await port.run('DELETE FROM background_skill WHERE background_id = ?', [backgroundId]);
  for (const skill of background.skills ?? []) {
    const skillId = await requiredReference(port, 'skill', skill.skill, sourceId);
    await port.run('INSERT INTO background_skill (background_id, skill_id) VALUES (?, ?)', [
      backgroundId,
      skillId,
    ]);
  }

  await port.run('DELETE FROM background_tool WHERE background_id = ?', [backgroundId]);
  for (const tool of background.tools ?? []) {
    const toolId = await requiredReference(port, 'tool', tool.tool, sourceId);
    await port.run('INSERT INTO background_tool (background_id, tool_id) VALUES (?, ?)', [
      backgroundId,
      toolId,
    ]);
  }
}

async function writeSubclassSatellites(
  port: ImportSession,
  subclass: PackSubclass,
  ids: PackIds,
  sourceId: number,
): Promise<void> {
  const subclassId = ids.subclasses.get(subclass.key)!;

  await port.run('DELETE FROM subclass_skill WHERE subclass_id = ?', [subclassId]);
  for (const skill of subclass.skills ?? []) {
    const skillId = await requiredReference(port, 'skill', skill.skill, sourceId);
    await port.run('INSERT INTO subclass_skill (subclass_id, skill_id) VALUES (?, ?)', [
      subclassId,
      skillId,
    ]);
  }

  await port.run('DELETE FROM subclass_tool WHERE subclass_id = ?', [subclassId]);
  for (const tool of subclass.tools ?? []) {
    const toolId = await requiredReference(port, 'tool', tool.tool, sourceId);
    await port.run('INSERT INTO subclass_tool (subclass_id, tool_id) VALUES (?, ?)', [
      subclassId,
      toolId,
    ]);
  }

  await port.run('DELETE FROM subclass_armour_type WHERE subclass_id = ?', [subclassId]);
  for (const armourType of subclass.armourTypes ?? []) {
    await port.run(
      'INSERT INTO subclass_armour_type (subclass_id, armour_type) VALUES (?, ?)',
      [subclassId, armourType],
    );
  }

  await writeSubclassProgress(port, subclass, subclassId, sourceId);
}

async function writeSubclassProgress(
  port: ImportSession,
  subclass: PackSubclass,
  subclassId: number,
  sourceId: number,
): Promise<void> {
  await port.run('DELETE FROM subclass_cantrip_count WHERE subclass_id = ?', [
    subclassId,
  ]);
  for (const count of subclass.cantripCounts ?? []) {
    await port.run(
      'INSERT INTO subclass_cantrip_count (subclass_id, class_level, cantrips) VALUES (?, ?, ?)',
      [subclassId, count.level, count.cantrips],
    );
  }

  await port.run('DELETE FROM subclass_prepared_count WHERE subclass_id = ?', [
    subclassId,
  ]);
  for (const count of preparedTotals(subclass.preparedCounts ?? [])) {
    await port.run(
      `INSERT INTO subclass_prepared_count
         (subclass_id, class_level, max_prepared)
       VALUES (?, ?, ?)`,
      [subclassId, count.level, count.maxPrepared],
    );
  }

  await port.run('DELETE FROM subclass_spell_slot WHERE subclass_id = ?', [
    subclassId,
  ]);
  for (const slot of subclass.spellSlots ?? []) {
    await port.run(
      `INSERT INTO subclass_spell_slot
         (subclass_id, class_level, slot_level, slot_count)
       VALUES (?, ?, ?, ?)`,
      [subclassId, slot.level, slot.slotLevel, slot.slotCount],
    );
  }

  await port.run('DELETE FROM subclass_spell WHERE subclass_id = ?', [subclassId]);
  for (const spellRef of subclass.spells ?? []) {
    const spellId = await requiredReference(port, 'spell', spellRef, sourceId);
    await port.run('INSERT INTO subclass_spell (subclass_id, spell_id) VALUES (?, ?)', [
      subclassId,
      spellId,
    ]);
  }
}

async function writeClassSatellites(
  port: ImportSession,
  classEntry: PackClass,
  ids: PackIds,
  sourceId: number,
  blockers: string[],
): Promise<void> {
  const classId = ids.classes.get(classEntry.key)!;

  await writeGrants(port, classEntry, classId, blockers);
  await writeClassProgress(port, classEntry, classId);
  await writeMulticlassPrereqs(port, classEntry, classId);
  await writeMulticlassTraits(port, classEntry, classId, sourceId);
  await writeCantripDamageDice(port, classEntry, classId, sourceId);
  await writeClassProficiencies(port, classEntry, classId, sourceId);
  await writeClassChoices(port, classEntry, classId, sourceId);
  await writeClassSpells(port, classEntry, classId, sourceId);

  for (const subclass of classEntry.subclasses ?? []) {
    await writeSubclassSatellites(port, subclass, ids, sourceId);
  }
}

/** A pack written for the old per-spell-level shape can carry several rows for
 *  one class level. The format stores one total now, so the highest wins, as
 *  the reader took the top row before. */
function preparedTotals(
  counts: readonly PackPreparedCount[],
): readonly { level: number; maxPrepared: number }[] {
  const best = new Map<number, number>();
  for (const count of counts) {
    const current = best.get(count.level);
    if (current === undefined || count.maxPrepared > current) {
      best.set(count.level, count.maxPrepared);
    }
  }
  return [...best.entries()].map(([level, maxPrepared]) => ({ level, maxPrepared }));
}

async function writeClassProgress(
  port: ImportSession,
  classEntry: PackClass,
  classId: number,
): Promise<void> {
  await port.run('DELETE FROM class_cantrip_count WHERE class_id = ?', [classId]);
  for (const count of classEntry.cantripCounts ?? []) {
    await port.run(
      'INSERT INTO class_cantrip_count (class_id, class_level, cantrips) VALUES (?, ?, ?)',
      [classId, count.level, count.cantrips],
    );
  }

  await port.run('DELETE FROM class_prepared_count WHERE class_id = ?', [classId]);
  for (const count of preparedTotals(classEntry.preparedCounts ?? [])) {
    await port.run(
      `INSERT INTO class_prepared_count
         (class_id, class_level, max_prepared)
       VALUES (?, ?, ?)`,
      [classId, count.level, count.maxPrepared],
    );
  }

  await port.run('DELETE FROM class_attack_count WHERE class_id = ?', [classId]);
  for (const count of classEntry.attackCounts ?? []) {
    await port.run(
      `INSERT INTO class_attack_count
         (class_id, class_level, attacks)
       VALUES (?, ?, ?)`,
      [classId, count.level, count.attacks],
    );
  }

  await port.run('DELETE FROM class_spell_slot WHERE class_id = ?', [classId]);
  for (const slot of classEntry.spellSlots ?? []) {
    await port.run(
      `INSERT INTO class_spell_slot
         (class_id, class_level, slot_level, slot_count)
       VALUES (?, ?, ?, ?)`,
      [classId, slot.level, slot.slotLevel, slot.slotCount],
    );
  }

  await port.run('DELETE FROM class_slot_recovery WHERE class_id = ?', [classId]);
  if (classEntry.slotRecovery !== null) {
    await port.run('INSERT INTO class_slot_recovery (class_id, interval) VALUES (?, ?)', [
      classId,
      classEntry.slotRecovery,
    ]);
  }
}

async function writeMulticlassPrereqs(
  port: ImportSession,
  classEntry: PackClass,
  classId: number,
): Promise<void> {
  await port.run('DELETE FROM class_multiclass_prereq WHERE class_id = ?', [classId]);
  await port.run('DELETE FROM class_multiclass_prereq_rule WHERE class_id = ?', [classId]);

  for (const [index, prereq] of (classEntry.multiclassPrereqs ?? []).entries()) {
    const groupNo = index + 1;
    await port.run(
      'INSERT INTO class_multiclass_prereq_rule (class_id, group_no, choose) VALUES (?, ?, ?)',
      [classId, groupNo, prereq.choose],
    );
    for (const ability of prereq.from) {
      const abilityId = await requiredCode(port, 'ability', ability);
      await port.run(
        `INSERT INTO class_multiclass_prereq
           (class_id, group_no, ability_id, min_score) VALUES (?, ?, ?, ?)`,
        [classId, groupNo, abilityId, prereq.minScore],
      );
    }
  }
}

async function writeMulticlassTraits(
  port: ImportSession,
  classEntry: PackClass,
  classId: number,
  sourceId: number,
): Promise<void> {
  // The other multiclass tables hang off this row and go with it.
  await port.run('DELETE FROM class_multiclass_traits WHERE class_id = ?', [classId]);
  const traits = classEntry.multiclass;
  if (traits === undefined) return;
  await port.run('INSERT INTO class_multiclass_traits (class_id) VALUES (?)', [classId]);

  for (const tool of traits.tools ?? []) {
    const toolId = await requiredReference(port, 'tool', tool.tool, sourceId);
    await port.run('INSERT INTO class_multiclass_tool (class_id, tool_id) VALUES (?, ?)', [
      classId,
      toolId,
    ]);
  }
  for (const armourType of traits.armourTypes ?? []) {
    await port.run(
      'INSERT INTO class_multiclass_armour_type (class_id, armour_type) VALUES (?, ?)',
      [classId, armourType],
    );
  }
  for (const category of traits.weaponCategories ?? []) {
    const categoryId = await requiredCode(port, 'weapon_category', category);
    await port.run(
      'INSERT INTO class_multiclass_weapon_category (class_id, category_id) VALUES (?, ?)',
      [classId, categoryId],
    );
  }
  await writeChoice(port, 'multiclassSkill', traits.skillChoice, classId, sourceId);
  await writeChoice(port, 'multiclassTool', traits.toolChoice, classId, sourceId);
}

async function writeCantripDamageDice(
  port: ImportSession,
  classEntry: PackClass,
  classId: number,
  sourceId: number,
): Promise<void> {
  await port.run('DELETE FROM cantrip_damage_dice WHERE class_id = ?', [classId]);
  for (const entry of classEntry.cantripDamageDice ?? []) {
    const spellId = await requiredReference(port, 'spell', entry.spell, sourceId);
    await port.run(
      `INSERT INTO cantrip_damage_dice (class_id, spell_id, from_level, dice)
       VALUES (?, ?, ?, ?)`,
      [classId, spellId, entry.fromLevel, entry.dice],
    );
  }
}

async function writeClassProficiencies(
  port: ImportSession,
  classEntry: PackClass,
  classId: number,
  sourceId: number,
): Promise<void> {
  await port.run('DELETE FROM class_saving_throw WHERE class_id = ?', [classId]);
  for (const ability of classEntry.savingThrows ?? []) {
    const abilityId = await requiredCode(port, 'ability', ability);
    await port.run('INSERT INTO class_saving_throw (class_id, ability_id) VALUES (?, ?)', [
      classId,
      abilityId,
    ]);
  }

  await port.run('DELETE FROM class_skill WHERE class_id = ?', [classId]);
  for (const skill of classEntry.skills ?? []) {
    const skillId = await requiredReference(port, 'skill', skill.skill, sourceId);
    await port.run('INSERT INTO class_skill (class_id, skill_id) VALUES (?, ?)', [
      classId,
      skillId,
    ]);
  }

  await port.run('DELETE FROM class_tool WHERE class_id = ?', [classId]);
  for (const tool of classEntry.tools ?? []) {
    const toolId = await requiredReference(port, 'tool', tool.tool, sourceId);
    await port.run('INSERT INTO class_tool (class_id, tool_id) VALUES (?, ?)', [classId, toolId]);
  }

  await port.run('DELETE FROM class_armour_type WHERE class_id = ?', [classId]);
  for (const armourType of classEntry.armourTypes ?? []) {
    await port.run('INSERT INTO class_armour_type (class_id, armour_type) VALUES (?, ?)', [
      classId,
      armourType,
    ]);
  }

  await port.run('DELETE FROM class_mastery_property_requirement WHERE class_id = ?', [classId]);
  await port.run('DELETE FROM class_weapon_category WHERE class_id = ?', [classId]);
  for (const category of classEntry.weaponCategories ?? []) {
    const categoryId = await requiredCode(port, 'weapon_category', category);
    await port.run(
      'INSERT INTO class_weapon_category (class_id, category_id) VALUES (?, ?)',
      [classId, categoryId],
    );
  }

  for (const requirement of classEntry.masteryRequirements ?? []) {
    const categoryId = await requiredCode(port, 'weapon_category', requirement.category);
    for (const property of requirement.properties) {
      const propertyId = await requiredCode(port, 'weapon_property', property);
      await port.run(
        `INSERT INTO class_mastery_property_requirement
           (class_id, category_id, property_id) VALUES (?, ?, ?)`,
        [classId, categoryId, propertyId],
      );
    }
  }
}

async function writeClassChoices(
  port: ImportSession,
  classEntry: PackClass,
  classId: number,
  sourceId: number,
): Promise<void> {
  await writeChoice(port, 'skill', classEntry.skillChoice, classId, sourceId);
  await writeChoice(port, 'tool', classEntry.toolChoice, classId, sourceId);
}

const CHOICE_TABLES = {
  skill: {
    pool: 'class_skill_choice',
    rule: 'class_skill_choice_rule',
    column: 'skill_id',
    kind: 'skill',
  },
  tool: {
    pool: 'class_tool_choice',
    rule: 'class_tool_choice_rule',
    column: 'tool_id',
    kind: 'tool',
  },
  multiclassSkill: {
    pool: 'class_multiclass_skill_choice',
    rule: 'class_multiclass_skill_choice_rule',
    column: 'skill_id',
    kind: 'skill',
  },
  multiclassTool: {
    pool: 'class_multiclass_tool_choice',
    rule: 'class_multiclass_tool_choice_rule',
    column: 'tool_id',
    kind: 'tool',
  },
} as const;

async function writeChoice(
  port: ImportSession,
  kind: keyof typeof CHOICE_TABLES,
  choice: PackClass['skillChoice'],
  classId: number,
  sourceId: number,
): Promise<void> {
  const tables = CHOICE_TABLES[kind];
  await port.run(`DELETE FROM "${tables.pool}" WHERE class_id = ?`, [classId]);
  await port.run(`DELETE FROM "${tables.rule}" WHERE class_id = ?`, [classId]);
  if (choice === undefined) return;

  if (!Number.isInteger(choice.choose) || choice.choose < 1) {
    throw new PackImportError([
      port.t({ key: 'pack.import.choiceCount', values: { kind: tables.kind } }),
    ]);
  }
  const from = choice.from ?? [];
  if (from.length === 0) {
    throw new PackImportError([
      port.t({ key: 'pack.import.choiceFrom', values: { kind: tables.kind } }),
    ]);
  }
  if (choice.choose > from.length) {
    throw new PackImportError([
      port.t({
        key: 'pack.import.choiceTooMany',
        values: { kind: tables.kind, choose: choice.choose, total: from.length },
      }),
    ]);
  }

  for (const ref of from) {
    const id = await requiredReference(port, tables.kind, ref, sourceId);
    await port.run(`INSERT INTO "${tables.pool}" (class_id, ${tables.column}) VALUES (?, ?)`, [
      classId,
      id,
    ]);
  }
  await port.run(`INSERT INTO "${tables.rule}" (class_id, choose) VALUES (?, ?)`, [
    classId,
    choice.choose,
  ]);
}

async function writeClassSpells(
  port: ImportSession,
  classEntry: PackClass,
  classId: number,
  sourceId: number,
): Promise<void> {
  // Only the links this source wrote are the class row's to replace: a pack
  // that attached a spell to this class owns that row and keeps it.
  await port.run('DELETE FROM class_spell WHERE class_id = ? AND source_id = ?', [
    classId,
    sourceId,
  ]);
  for (const spellRef of classEntry.spells ?? []) {
    const spellId = await requiredReference(port, 'spell', spellRef, sourceId);
    await port.run(
      'INSERT OR IGNORE INTO class_spell (class_id, spell_id, source_id) VALUES (?, ?, ?)',
      [classId, spellId, sourceId],
    );
  }
}

/** A spell row can name classes whose list it joins when the pack does not
 *  declare them; a declared class lists its spells on its own row. The link is
 *  owned by the spell's source so a class reseed does not drop it. */
async function writeSpellClassLists(
  port: ImportSession,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
): Promise<void> {
  await port.run(
    `DELETE FROM class_spell
      WHERE source_id = ?
        AND class_id IN (SELECT id FROM class WHERE source_id <> ?)`,
    [sourceId, sourceId],
  );
  for (const spell of file.spells ?? []) {
    if ((spell.classes ?? []).length === 0) continue;
    const spellId = ids.spells.get(spell.key);
    if (spellId === undefined) continue;
    for (const classRef of spell.classes ?? []) {
      const classId = await requiredReference(port, 'class', classRef, sourceId);
      const owner = await port.get<{ source_id: number }>(
        'SELECT source_id FROM class WHERE id = ?',
        [classId],
      );
      if (owner?.source_id === sourceId) continue;
      await port.run(
        'INSERT OR IGNORE INTO class_spell (class_id, spell_id, source_id) VALUES (?, ?, ?)',
        [classId, spellId, sourceId],
      );
    }
  }
}

async function writeFeatSatellites(
  port: ImportSession,
  feat: PackFeat,
  ids: PackIds,
  sourceId: number,
): Promise<void> {
  const featId = ids.feats.get(feat.key)!;

  await port.run('UPDATE feat SET ability_prereq_mode = ? WHERE id = ?', [
    feat.abilityPrereqMode ?? 'all',
    featId,
  ]);
  await port.run('DELETE FROM feat_ability_prereq WHERE feat_id = ?', [featId]);
  for (const prereq of feat.abilityPrereqs ?? []) {
    const abilityId = await requiredCode(port, 'ability', prereq.ability);
    await port.run(
      'INSERT INTO feat_ability_prereq (feat_id, ability_id, min_score) VALUES (?, ?, ?)',
      [featId, abilityId, prereq.minScore],
    );
  }

  await port.run('DELETE FROM feat_effect WHERE feat_id = ?', [featId]);
  for (const effect of feat.effects ?? []) {
    await port.run('INSERT INTO feat_effect (feat_id, effect_id) VALUES (?, ?)', [
      featId,
      ids.effects.get(effect.key)!,
    ]);
  }

  await port.run('DELETE FROM feat_prereq_feature_group WHERE feat_id = ?', [featId]);
  for (const [index, group] of (feat.featurePrereqs ?? []).entries()) {
    const groupNo = index + 1;
    await port.run(
      'INSERT INTO feat_prereq_feature_group (feat_id, group_no, choose) VALUES (?, ?, ?)',
      [featId, groupNo, group.choose],
    );
    for (const feature of group.from) {
      await port.run(
        'INSERT INTO feat_prereq_feature_option (feat_id, group_no, feature_id) VALUES (?, ?, ?)',
        [featId, groupNo, await requiredReference(port, 'feature', feature, sourceId)],
      );
    }
  }

  await writeOneFeatChoices(port, sourceId, featId, feat);
}

/** The feat-side twin of `writeOneFeatureChoices`. Feat choices live in their
 *  own tables; the option columns are the same, so the payload mapper is
 *  shared. Deleting the feat's choices cascades their options and counts, and
 *  the character rows key on (feat, choice key), not on the choice id. */
async function writeOneFeatChoices(
  port: ImportSession,
  sourceId: number,
  featId: number,
  feat: PackFeat,
): Promise<void> {
  for (const choice of feat.choices ?? []) {
    const kind = choice.kind ?? 'unknown';
    await ensureChoiceKind(port, kind);
    const poolKind = choice.pool === 'any_class' ? 'class_spell' : choice.pool ?? null;
    const values = [
      kind,
      choice.choose ?? 1,
      choice.abilityBonus ?? null,
      choice.abilityMax ?? null,
      choice.countBasis ?? 'level',
      bool(choice.ritualOnly ?? false),
      poolKind,
      choice.pool === 'any_class' ? 1 : 0,
      choice.minSpellLevel ?? null,
      choice.maxSpellLevel ?? null,
      choice.change ?? null,
    ];
    // The character pick references (feat, choice key), not the choice id.
    // Updating the row in place preserves it; deleting the choice would fail
    // on a character that already answered it.
    const existing = await port.get<{ id: number }>(
      'SELECT id FROM feat_choice WHERE feat_id = ? AND choice_key = ?',
      [featId, choice.key],
    );
    let choiceId: number;
    if (existing === undefined) {
      choiceId = await port.allocateId('feat_choice');
      await port.run(
        `INSERT INTO feat_choice
           (id, feat_id, choice_key, kind, choose, ability_bonus, ability_max,
            count_basis, ritual_only, pool_kind, pool_any_class, min_spell_level,
            max_spell_level, change_rule)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [choiceId, featId, choice.key, ...values],
      );
    } else {
      choiceId = existing.id;
      await port.run(
        `UPDATE feat_choice
            SET kind = ?, choose = ?, ability_bonus = ?, ability_max = ?,
                count_basis = ?, ritual_only = ?, pool_kind = ?, pool_any_class = ?,
                min_spell_level = ?, max_spell_level = ?, change_rule = ?
          WHERE id = ?`,
        [...values, choiceId],
      );
    }
    await writeSpellClass(port, sourceId, 'feat_choice', choiceId, choice.spellClass);
    await writeSpellFilter(port, sourceId, 'feat_choice', choiceId, choice);
    await port.run('DELETE FROM feat_choice_count WHERE choice_id = ?', [choiceId]);
    for (const count of choice.counts ?? []) {
      await port.run(
        'INSERT INTO feat_choice_count (choice_id, level, count) VALUES (?, ?, ?)',
        [choiceId, count.level, count.count],
      );
    }
    await port.run('DELETE FROM feat_choice_option WHERE choice_id = ?', [choiceId]);
    let optionNo = 0;
    for (const option of choice.options ?? []) {
      optionNo += 1;
      const column = await choiceOptionColumn(port, sourceId, kind, option);
      await port.run(
        `INSERT INTO feat_choice_option (choice_id, option_no, ${column.name}) VALUES (?, ?, ?)`,
        [choiceId, optionNo, column.value],
      );
    }
  }
}

/** A named option is a feature too, and what it grants (a rune's spells)
 *  belongs to it, so each level of options is written as its parent is. */
async function writeFeatureAndOptionSatellites(
  port: ImportSession,
  feature: PackFeature,
  ids: PackIds,
  sourceId: number,
): Promise<void> {
  await writeFeatureSatellites(port, feature, ids, sourceId);
  for (const option of feature.options ?? []) {
    await writeFeatureAndOptionSatellites(port, option, ids, sourceId);
  }
}

async function writeFeatureSatellites(
  port: ImportSession,
  feature: PackFeature,
  ids: PackIds,
  sourceId: number,
): Promise<void> {
  const featureId = ids.features.get(feature.key)!;

  await port.run('DELETE FROM feature_spell WHERE feature_id = ?', [featureId]);
  for (const spellRef of feature.spells ?? []) {
    const spellId = await requiredReference(port, 'spell', spellRef, sourceId);
    await port.run('INSERT INTO feature_spell (feature_id, spell_id) VALUES (?, ?)', [
      featureId,
      spellId,
    ]);
  }

  await port.run('DELETE FROM granted_spell WHERE feature_id = ?', [featureId]);
  for (const granted of feature.grantedSpells ?? []) {
    const spellId = await requiredReference(port, 'spell', granted.spell, sourceId);
    let swapClassId: number | null = null;
    if (granted.swapClass !== undefined) {
      swapClassId = await requiredReference(port, 'class', granted.swapClass, sourceId);
    }
    await port.run(
      `INSERT INTO granted_spell (feature_id, spell_id, grant_level, replaceable, swap_class_id)
       VALUES (?, ?, ?, ?, ?)`,
      [featureId, spellId, granted.grantLevel, bool(granted.replaceable), swapClassId],
    );
  }

  await port.run('DELETE FROM feature_effect WHERE feature_id = ?', [featureId]);
  for (const effect of feature.effects ?? []) {
    await port.run('INSERT INTO feature_effect (feature_id, effect_id) VALUES (?, ?)', [
      featureId,
      ids.effects.get(effect.key)!,
    ]);
  }

  await writeDamageModifiers(port, 'feature_damage_modifier', featureId, feature.damageModifiers);
}

async function writeSpellSatellites(
  port: ImportSession,
  spell: PackSpell,
  ids: PackIds,
): Promise<void> {
  const spellId = ids.spells.get(spell.key)!;

  await port.run('DELETE FROM spell_damage_type WHERE spell_id = ?', [spellId]);
  for (const damage of spell.damageTypes ?? []) {
    const damageTypeId = await requiredCode(port, 'damage_type', damage.damageType);
    await port.run(
      'INSERT INTO spell_damage_type (spell_id, damage_type_id, selection, delivery) VALUES (?, ?, ?, ?)',
      [spellId, damageTypeId, damage.selection, damage.delivery],
    );
  }

  await port.run('DELETE FROM spell_effect WHERE spell_id = ?', [spellId]);
  for (const effect of spell.effects ?? []) {
    await port.run('INSERT INTO spell_effect (spell_id, effect_id) VALUES (?, ?)', [
      spellId,
      ids.effects.get(effect.key)!,
    ]);
  }

  await writeDamageModifiers(port, 'spell_damage_modifier', spellId, spell.damageModifiers);
  await writeSpellRolls(port, spell, spellId);
}

/** The spell's own rolls: attack, save, damage, heal and the scaling rows. A
 *  spell with none of them is still castable; the sheet logs the cast. */
async function writeSpellRolls(
  port: ImportSession,
  spell: PackSpell,
  spellId: number,
): Promise<void> {
  await port.run('DELETE FROM spell_attack WHERE spell_id = ?', [spellId]);
  if (spell.attack !== undefined) {
    const abilityId =
      spell.attack.ability === undefined
        ? null
        : await requiredCode(port, 'ability', spell.attack.ability);
    await port.run(
      'INSERT INTO spell_attack (spell_id, ability_id, bonus) VALUES (?, ?, ?)',
      [spellId, abilityId, spell.attack.bonus ?? 0],
    );
  }

  await port.run('DELETE FROM spell_save WHERE spell_id = ?', [spellId]);
  if (spell.save !== undefined) {
    await port.run('INSERT INTO spell_save (spell_id, ability_id) VALUES (?, ?)', [
      spellId,
      await requiredCode(port, 'ability', spell.save.ability),
    ]);
  }

  await port.run('DELETE FROM spell_damage WHERE spell_id = ?', [spellId]);
  for (const [index, damage] of (spell.damage ?? []).entries()) {
    await port.run(
      `INSERT INTO spell_damage
         (spell_id, damage_no, dice, damage_type_id, separate, save_ability_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        spellId,
        index + 1,
        damage.dice,
        await requiredCode(port, 'damage_type', damage.type),
        Number(damage.separate ?? false),
        await damageSaveId(port, damage),
      ],
    );
  }

  await port.run('DELETE FROM spell_heal WHERE spell_id = ?', [spellId]);
  if (spell.heal !== undefined) {
    await port.run('INSERT INTO spell_heal (spell_id, dice) VALUES (?, ?)', [
      spellId,
      spell.heal,
    ]);
  }

  await port.run('DELETE FROM spell_scaling WHERE spell_id = ?', [spellId]);
  for (const row of spell.scaling ?? []) {
    const damage = row.damage ?? [];
    if (damage.length === 0) {
      await port.run(
        `INSERT INTO spell_scaling (spell_id, level, damage_no, heal, note)
         VALUES (?, ?, 0, ?, ?)`,
        [spellId, row.level, row.heal ?? null, row.note ?? null],
      );
      continue;
    }
    for (const [index, entry] of damage.entries()) {
      await port.run(
        `INSERT INTO spell_scaling
           (spell_id, level, damage_no, dice, damage_type_id, heal, note, separate)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          spellId,
          row.level,
          index + 1,
          entry.dice,
          await requiredCode(port, 'damage_type', entry.type),
          row.heal ?? null,
          row.note ?? null,
          Number(entry.separate ?? false),
        ],
      );
    }
  }
}

async function writeEffectSatellites(
  port: ImportSession,
  effect: PackEffect,
  ids: PackIds,
  sourceId: number,
): Promise<void> {
  const effectId = ids.effects.get(effect.key)!;

  await writeRollModifiers(port, sourceId, effect, effectId);
  await writeRecharge(port, effect, effectId);
  await writeAbilityModifiers(port, effect, effectId);
  await writeSpeed(port, effect, effectId);
  await writeSenses(port, effect, effectId);
  await writeCrit(port, effect, effectId);
  await writeSize(port, effect, effectId);
  await writeEffectWeaponProperties(port, effect, effectId);
  await writeEffectLanguages(port, effect, effectId, sourceId);
  await writeConditionModifiers(port, effect, effectId, sourceId);
  await writeEffectDamageModifiers(port, effect, effectId);
  await writeEffectSaveProficiencies(port, effect, effectId);
  await writeActionEconomy(port, effect, effectId);
  await writeArmourClass(port, effect, effectId);
  await writeCantripRange(port, effect, effectId, sourceId);
  await writeTraits(port, effect, effectId, sourceId);
}

async function writeTraits(
  port: ImportSession,
  effect: PackEffect,
  effectId: number,
  sourceId: number,
): Promise<void> {
  await port.run('UPDATE effect SET while_effect_id = ? WHERE id = ?', [
    effect.whileActive === undefined
      ? null
      : await requiredReference(port, 'effect', effect.whileActive, sourceId),
    effectId,
  ]);
  await port.run('DELETE FROM effect_trait WHERE effect_id = ?', [effectId]);
  for (const trait of effect.traits ?? []) {
    await port.run(
      `INSERT INTO effect_trait (effect_id, kind, amount, ability_id, spell_id, resource_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        effectId,
        trait.kind,
        trait.amount ?? null,
        trait.ability === undefined ? null : await requiredCode(port, 'ability', trait.ability),
        trait.spell === undefined
          ? null
          : await requiredReference(port, 'spell', trait.spell, sourceId),
        trait.resource === undefined
          ? null
          : await requiredReference(port, 'resource', trait.resource, sourceId),
      ],
    );
  }
}

async function writeCantripRange(
  port: ImportSession,
  effect: PackEffect,
  effectId: number,
  sourceId: number,
): Promise<void> {
  await port.run('DELETE FROM effect_cantrip_range WHERE effect_id = ?', [effectId]);
  if (effect.cantripRange !== undefined) {
    const range = effect.cantripRange;
    await port.run(
      `INSERT INTO effect_cantrip_range
         (effect_id, class_id, owner_level, min_range, bonus_range, per_level, spell_picked)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        effectId,
        await requiredReference(port, 'class', range.class, sourceId),
        range.ownerLevel ?? 1,
        range.minRange,
        range.bonusRange,
        bool(range.perLevel ?? false),
        bool(range.picked ?? false),
      ],
    );
  }
}

async function writeActionEconomy(
  port: ImportSession,
  effect: PackEffect,
  effectId: number,
): Promise<void> {
  await port.run('DELETE FROM effect_action_override WHERE effect_id = ?', [effectId]);
  for (const override of effect.actionOverrides ?? []) {
    await port.run(
      `INSERT INTO effect_action_override (effect_id, action, activation)
       VALUES (?, ?, ?)`,
      [effectId, override.action, override.activation],
    );
  }
  await port.run('DELETE FROM effect_extra_action WHERE effect_id = ?', [effectId]);
  if (effect.extraActions !== undefined) {
    await port.run(
      'INSERT INTO effect_extra_action (effect_id, amount) VALUES (?, ?)',
      [effectId, effect.extraActions],
    );
  }
  await port.run('DELETE FROM effect_weapon_style WHERE effect_id = ?', [effectId]);
  if (effect.weaponStyle !== undefined) {
    await port.run(
      `INSERT INTO effect_weapon_style (effect_id, off_hand_modifier, two_handed_minimum)
       VALUES (?, ?, ?)`,
      [
        effectId,
        bool(effect.weaponStyle.offHandModifier ?? false),
        effect.weaponStyle.twoHandedMinimum ?? null,
      ],
    );
  }
  await port.run('DELETE FROM effect_attunement WHERE effect_id = ?', [effectId]);
  if (effect.attunementMax !== undefined) {
    await port.run('INSERT INTO effect_attunement (effect_id, max_items) VALUES (?, ?)', [
      effectId,
      effect.attunementMax,
    ]);
  }
  await port.run('DELETE FROM effect_hp_max WHERE effect_id = ?', [effectId]);
  if (effect.hpMaxPerLevel !== undefined) {
    await port.run(
      'INSERT INTO effect_hp_max (effect_id, per_level) VALUES (?, ?)',
      [effectId, effect.hpMaxPerLevel],
    );
  }
}

async function writeEffectDamageModifiers(
  port: ImportSession,
  effect: PackEffect,
  effectId: number,
): Promise<void> {
  await port.run('DELETE FROM effect_damage_modifier WHERE effect_id = ?', [effectId]);
  for (const modifier of effect.damageModifiers ?? []) {
    await port.run(
      `INSERT INTO effect_damage_modifier (effect_id, damage_type_id, relation)
       VALUES (?, ?, ?)`,
      [
        effectId,
        await requiredCode(port, 'damage_type', modifier.damageType),
        modifier.relation,
      ],
    );
  }
}

async function writeEffectSaveProficiencies(
  port: ImportSession,
  effect: PackEffect,
  effectId: number,
): Promise<void> {
  await port.run('DELETE FROM effect_save_proficiency WHERE effect_id = ?', [effectId]);
  for (const ability of effect.saveProficiencies ?? []) {
    await port.run(
      'INSERT INTO effect_save_proficiency (effect_id, ability_id) VALUES (?, ?)',
      [effectId, await requiredCode(port, 'ability', ability)],
    );
  }
}

async function writeRollModifiers(
  port: ImportSession,
  sourceId: number,
  effect: PackEffect,
  effectId: number,
): Promise<void> {
  await port.run('DELETE FROM effect_roll_modifier WHERE effect_id = ?', [effectId]);
  for (const modifier of effect.rollModifiers ?? []) {
    const scopeId = await requiredCode(port, 'roll_scope', modifier.scope);
    let damageTypeId: number | null = null;
    if (modifier.damageType !== undefined) {
      damageTypeId = await requiredCode(port, 'damage_type', modifier.damageType);
    }
    const abilityId =
      modifier.ability === undefined
        ? null
        : await requiredCode(port, 'ability', modifier.ability);
    const basisId =
      modifier.basis === undefined
        ? null
        : await requiredCode(port, 'ability', modifier.basis);
    const when = modifier.when;
    const whenAbilityId =
      when !== undefined && when.kind === 'ability_at_least'
        ? await requiredCode(port, 'ability', when.ability)
        : null;
    let spellClassId: number | null = null;
    if (modifier.spell?.class !== undefined) {
      spellClassId = await requiredReference(port, 'class', modifier.spell.class, sourceId);
    }
    let spellDamageTypeId: number | null = null;
    if (modifier.spell?.damageType !== undefined) {
      spellDamageTypeId = await requiredCode(port, 'damage_type', modifier.spell.damageType);
    }
    let skillId: number | null = null;
    if (modifier.skill !== undefined) {
      skillId = await requiredReference(port, 'skill', modifier.skill, sourceId);
    }
    const modifierId = await port.allocateId('effect_roll_modifier');
    await port.run(
      `INSERT INTO effect_roll_modifier
         (id, effect_id, scope_id, kind, amount, dice, damage_type_id, trigger_text,
          ability_id, basis_id, multiplier_num, multiplier_den, when_kind,
          when_ability_id, when_min, limit_kind, weapon_range, spell_cantrip,
          spell_class_id, spell_school, spell_damage_type_id, skill_id, min_amount,
          spell_picked)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        modifierId,
        effectId,
        scopeId,
        modifier.kind,
        modifier.amount ?? 0,
        modifier.dice ?? null,
        damageTypeId,
        modifier.triggerText ?? null,
        abilityId,
        basisId,
        modifier.multiplier?.numerator ?? 1,
        modifier.multiplier?.denominator ?? 1,
        when?.kind ?? 'always',
        whenAbilityId,
        when !== undefined && when.kind === 'ability_at_least' ? when.score : null,
        modifier.limit ?? 'none',
        modifier.weaponRange ?? null,
        bool(modifier.spell?.cantrip ?? false),
        spellClassId,
        modifier.spell?.school ?? null,
        spellDamageTypeId,
        skillId,
        modifier.minAmount ?? null,
        bool(modifier.spell?.picked ?? false),
      ],
    );
    for (const row of modifier.byLevel ?? []) {
      await port.run(
        `INSERT INTO effect_roll_modifier_by_level
           (modifier_id, owner_level, amount, dice)
         VALUES (?, ?, ?, ?)`,
        [modifierId, row.level, row.amount ?? null, row.dice ?? null],
      );
    }
  }
}

async function writeArmourClass(
  port: ImportSession,
  effect: PackEffect,
  effectId: number,
): Promise<void> {
  await port.run('DELETE FROM effect_armour_class_ability WHERE effect_id = ?', [effectId]);
  await port.run('DELETE FROM effect_armour_class WHERE effect_id = ?', [effectId]);
  const armourClass = effect.armourClass;
  if (armourClass === undefined) return;

  await port.run(
    `INSERT INTO effect_armour_class
       (effect_id, kind, base_ac, requires_no_armour, requires_no_shield,
        requires_no_heavy_armour, requires_armour)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      effectId,
      armourClass.kind,
      armourClass.base,
      (armourClass.requiresNoArmour ?? armourClass.kind === 'formula') ? 1 : 0,
      armourClass.requiresNoShield === true ? 1 : 0,
      armourClass.requiresNoHeavyArmour === true ? 1 : 0,
      bool(armourClass.requiresArmour ?? false),
    ],
  );
  for (const ability of armourClass.abilities ?? []) {
    await port.run(
      `INSERT INTO effect_armour_class_ability (effect_id, ability_id)
       VALUES (?, ?)`,
      [effectId, await requiredCode(port, 'ability', ability)],
    );
  }
}

async function writeRecharge(
  port: ImportSession,
  effect: PackEffect,
  effectId: number,
): Promise<void> {
  await port.run('DELETE FROM effect_recharge WHERE effect_id = ?', [effectId]);
  await port.run('DELETE FROM effect_recharge_level_bonus WHERE effect_id = ?', [effectId]);
  if (effect.recharge === undefined) return;

  await port.run(
    `INSERT INTO effect_recharge
       (effect_id, interval, uses_max, short_rest_returns)
     VALUES (?, ?, ?, ?)`,
    [
      effectId,
      effect.recharge.interval,
      effect.recharge.usesMax,
      effect.recharge.shortRestReturns ?? null,
    ],
  );
  for (const bonus of effect.recharge.levelBonuses ?? []) {
    await port.run(
      `INSERT INTO effect_recharge_level_bonus
         (effect_id, class_level, uses_bonus)
       VALUES (?, ?, ?)`,
      [effectId, bonus.classLevel, bonus.usesBonus],
    );
  }
}

async function writeAbilityModifiers(
  port: ImportSession,
  effect: PackEffect,
  effectId: number,
): Promise<void> {
  await port.run('DELETE FROM effect_modifier WHERE effect_id = ?', [effectId]);
  for (const modifier of effect.modifiers ?? []) {
    const abilityId = await requiredCode(port, 'ability', modifier.ability);
    await port.run(
      `INSERT INTO effect_modifier
         (effect_id, ability_id, amount, max_score, max_delta, sets_to_personal_max)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        effectId,
        abilityId,
        modifier.amount,
        modifier.maxScore ?? 20,
        modifier.maxDelta ?? null,
        bool(modifier.setsToPersonalMax ?? false),
      ],
    );
  }
}

async function writeSpeed(port: ImportSession, effect: PackEffect, effectId: number): Promise<void> {
  await port.run('DELETE FROM effect_speed WHERE effect_id = ?', [effectId]);
  await port.run('DELETE FROM effect_speed_by_level WHERE effect_id = ?', [effectId]);
  const rows = new Map<SpeedKind, PackEffectSpeed>();
  if (effect.speed !== undefined) rows.set(effect.speed.kind ?? 'walk', effect.speed);
  for (const row of effect.speeds ?? []) rows.set(row.kind ?? 'walk', row);
  for (const [kind, row] of rows) {
    await port.run(
      `INSERT INTO effect_speed (effect_id, kind, speed_delta, multiplier, fixed_speed)
       VALUES (?, ?, ?, ?, ?)`,
      [effectId, kind, row.speedDelta, row.multiplier ?? 1, row.fixed ?? null],
    );
  }
  for (const row of rows.get('walk')?.byLevel ?? []) {
    await port.run(
      `INSERT INTO effect_speed_by_level (effect_id, owner_level, speed_delta)
       VALUES (?, ?, ?)`,
      [effectId, row.level, row.speedDelta],
    );
  }
}

async function writeSenses(
  port: ImportSession,
  effect: PackEffect,
  effectId: number,
): Promise<void> {
  await port.run('DELETE FROM effect_sense WHERE effect_id = ?', [effectId]);
  const ranges = new Map<SenseKind, number>();
  if (effect.darkvision !== undefined) {
    ranges.set('darkvision', effect.darkvision.rangeFeet);
  }
  for (const sense of effect.senses ?? []) ranges.set(sense.kind, sense.rangeFeet);
  for (const [kind, rangeFeet] of ranges) {
    await port.run(
      `INSERT INTO effect_sense (effect_id, kind, range_feet) VALUES (?, ?, ?)`,
      [effectId, kind, rangeFeet],
    );
  }
}

async function writeCrit(port: ImportSession, effect: PackEffect, effectId: number): Promise<void> {
  await port.run('DELETE FROM effect_crit WHERE effect_id = ?', [effectId]);
  if (effect.crit === undefined) return;
  await port.run('INSERT INTO effect_crit (effect_id, threshold) VALUES (?, ?)', [
    effectId,
    effect.crit.threshold,
  ]);
}

async function writeSize(port: ImportSession, effect: PackEffect, effectId: number): Promise<void> {
  await port.run('DELETE FROM effect_size WHERE effect_id = ?', [effectId]);
  if (effect.size === undefined) return;
  await port.run('INSERT INTO effect_size (effect_id, size) VALUES (?, ?)', [
    effectId,
    effect.size,
  ]);
}

async function writeEffectWeaponProperties(
  port: ImportSession,
  effect: PackEffect,
  effectId: number,
): Promise<void> {
  await port.run('DELETE FROM effect_weapon_property WHERE effect_id = ?', [effectId]);
  for (const property of effect.weaponProperties ?? []) {
    const propertyId = await requiredCode(port, 'weapon_property', property);
    await port.run('INSERT INTO effect_weapon_property (effect_id, property_id) VALUES (?, ?)', [
      effectId,
      propertyId,
    ]);
  }
}

async function writeEffectLanguages(
  port: ImportSession,
  effect: PackEffect,
  effectId: number,
  sourceId: number,
): Promise<void> {
  await port.run('DELETE FROM effect_language WHERE effect_id = ?', [effectId]);
  for (const language of effect.languages ?? []) {
    const languageId = await requiredReference(port, 'language', language, sourceId);
    await port.run('INSERT INTO effect_language (effect_id, language_id) VALUES (?, ?)', [
      effectId,
      languageId,
    ]);
  }
}

async function writeConditionModifiers(
  port: ImportSession,
  effect: PackEffect,
  effectId: number,
  sourceId: number,
): Promise<void> {
  await port.run('DELETE FROM effect_condition_modifier WHERE effect_id = ?', [effectId]);
  for (const modifier of effect.conditionModifiers ?? []) {
    const conditionId = await requiredReference(port, 'condition', modifier.condition, sourceId);
    await port.run(
      'INSERT INTO effect_condition_modifier (effect_id, condition_id, relation) VALUES (?, ?, ?)',
      [effectId, conditionId, modifier.relation],
    );
  }
}

const DAMAGE_MODIFIER_JUNCTIONS = {
  feature_damage_modifier: 'feature_id',
  item_damage_modifier: 'item_id',
  spell_damage_modifier: 'spell_id',
} as const;

type DamageModifierJunction = keyof typeof DAMAGE_MODIFIER_JUNCTIONS;

async function findOrCreateDamageModifier(
  port: ImportSession,
  damageTypeId: number,
  relation: string,
): Promise<number> {
  return port.damageModifierId(damageTypeId, relation);
}

async function writeDamageModifiers(
  port: ImportSession,
  junction: DamageModifierJunction,
  parentId: number,
  modifiers: readonly PackDamageModifierRef[] | undefined,
): Promise<void> {
  const column = DAMAGE_MODIFIER_JUNCTIONS[junction];
  await port.run(`DELETE FROM ${junction} WHERE ${column} = ?`, [parentId]);
  for (const modifier of modifiers ?? []) {
    const damageTypeId = await requiredCode(port, 'damage_type', modifier.damageType);
    const damageModifierId = await findOrCreateDamageModifier(
      port,
      damageTypeId,
      modifier.relation,
    );
    await port.run(
      `INSERT INTO ${junction} (${column}, damage_modifier_id, conditions_note) VALUES (?, ?, ?)`,
      [parentId, damageModifierId, modifier.conditionsNote ?? null],
    );
  }
}

async function writeWeapon(
  port: ImportSession,
  itemKey: string,
  weapon: PackWeapon,
  itemId: number,
  sourceId: number,
): Promise<void> {
  if (weapon.damageType === undefined) {
    throw new PackImportError([
      port.t({ key: 'pack.import.weaponDamage', values: { key: itemKey } }),
    ]);
  }

  const categoryId = await requiredCode(port, 'weapon_category', weapon.category);
  const damageTypeId = await requiredCode(port, 'damage_type', weapon.damageType);
  let masteryId: number | null = null;
  if (weapon.masteryProperty !== undefined) {
    masteryId = await requiredCode(port, 'mastery_property', weapon.masteryProperty);
  }

  let ammunitionId: number | null = null;
  if (weapon.ammunition !== undefined) {
    ammunitionId = await requiredReference(port, 'item', weapon.ammunition, sourceId);
    if (!(await port.hasAmmunition(ammunitionId))) {
      throw new PackImportError([
        port.t({
          key: 'pack.import.weaponAmmunition',
          values: { key: itemKey, ammunition: weapon.ammunition },
        }),
      ]);
    }
  }

  const thrown = thrownRangeOf(weapon.thrownRange);

  const values = [
    categoryId,
    weapon.damageDice,
    damageTypeId,
    masteryId,
    weapon.versatileDice ?? null,
    weapon.attackBonus ?? 0,
    weapon.damageBonus ?? 0,
    thrown?.normal ?? null,
    thrown?.long ?? null,
    weapon.range?.normal ?? null,
    weapon.range?.long ?? null,
    ammunitionId,
  ];

  if (await port.hasWeapon(itemId)) {
    await port.run(
      `UPDATE weapon
          SET category_id = ?, damage_dice = ?, damage_type_id = ?, mastery_property_id = ?,
              versatile_dice = ?, attack_bonus = ?, damage_bonus = ?,
              thrown_range = ?, thrown_range_long = ?,
              range_normal = ?, range_long = ?, ammunition_id = ?
        WHERE item_id = ?`,
      [...values, itemId],
    );
    return;
  }

  await port.run(
    `INSERT INTO weapon
       (item_id, category_id, damage_dice, damage_type_id, mastery_property_id,
        versatile_dice, attack_bonus, damage_bonus, thrown_range, thrown_range_long,
        range_normal, range_long, ammunition_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [itemId, ...values],
  );
  port.rememberWeapon(itemId, true);
}

/** A pack written before the pair carries one number: the normal range. */
function thrownRangeOf(
  range: PackWeapon['thrownRange'],
): PackWeaponRange | null {
  if (range === undefined) return null;
  if (typeof range === 'number') return { normal: range };
  return range;
}

async function writeArmour(
  port: ImportSession,
  armour: PackArmour,
  itemId: number,
): Promise<void> {
  const values = [
    armour.armourType,
    armour.baseAc,
    armour.maxDexBonus ?? null,
    bool(armour.stealthDisadvantage),
    armour.strength ?? null,
  ];
  if (await port.hasArmour(itemId)) {
    await port.run(
      `UPDATE armour
          SET armour_type = ?, base_ac = ?, max_dex_bonus = ?, stealth_disadvantage = ?,
              strength = ?
        WHERE item_id = ?`,
      [...values, itemId],
    );
    return;
  }
  await port.run(
    `INSERT INTO armour
       (item_id, armour_type, base_ac, max_dex_bonus, stealth_disadvantage, strength)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [itemId, ...values],
  );
  port.rememberArmour(itemId, true);
}

async function writeAmmunitionMarkers(
  port: ImportSession,
  file: PackFile,
  ids: PackIds,
): Promise<void> {
  for (const item of file.items ?? []) {
    const itemId = ids.items.get(item.key)!;
    const existing = await port.hasAmmunition(itemId);
    if (item.ammunition) {
      if (!existing) {
        await port.run('INSERT INTO ammunition (item_id) VALUES (?)', [itemId]);
        port.rememberAmmunition(itemId, true);
      }
    } else if (existing) {
      await port.run('DELETE FROM ammunition WHERE item_id = ?', [itemId]);
      port.rememberAmmunition(itemId, false);
    }
  }
}

async function writeItemSatellites(
  port: ImportSession,
  item: PackItem,
  ids: PackIds,
  sourceId: number,
): Promise<void> {
  const itemId = ids.items.get(item.key)!;

  if (item.weapon) {
    await writeWeapon(port, item.key, item.weapon, itemId, sourceId);
  } else {
    await port.run('DELETE FROM weapon WHERE item_id = ?', [itemId]);
    port.rememberWeapon(itemId, false);
  }

  if (item.armour) {
    await writeArmour(port, item.armour, itemId);
  } else {
    await port.run('DELETE FROM armour WHERE item_id = ?', [itemId]);
    port.rememberArmour(itemId, false);
  }

  await port.run('DELETE FROM weapon_property_map WHERE item_id = ?', [itemId]);
  for (const property of item.weapon?.properties ?? []) {
    const propertyId = await requiredCode(port, 'weapon_property', property);
    await port.run('INSERT INTO weapon_property_map (item_id, property_id) VALUES (?, ?)', [
      itemId,
      propertyId,
    ]);
  }

  await port.run('DELETE FROM item_effect WHERE item_id = ?', [itemId]);
  for (const effect of item.effects ?? []) {
    await port.run('INSERT INTO item_effect (item_id, effect_id) VALUES (?, ?)', [
      itemId,
      ids.effects.get(effect.key)!,
    ]);
  }

  await writeDamageModifiers(port, 'item_damage_modifier', itemId, item.damageModifiers);
}

async function writeInvocationSatellites(
  port: ImportSession,
  invocation: PackInvocation,
  ids: PackIds,
  sourceId: number,
): Promise<void> {
  const invocationId = ids.invocations.get(invocation.key);
  if (invocationId === undefined) return;

  await port.run('DELETE FROM invocation_prereq_feature WHERE invocation_id = ?', [invocationId]);
  for (const feature of invocation.featurePrereqs ?? []) {
    await port.run(
      'INSERT INTO invocation_prereq_feature (invocation_id, feature_id) VALUES (?, ?)',
      [invocationId, await requiredReference(port, 'feature', feature, sourceId)],
    );
  }
  await port.run('DELETE FROM invocation_prereq_invocation WHERE invocation_id = ?', [
    invocationId,
  ]);
  for (const required of invocation.invocationPrereqs ?? []) {
    await port.run(
      'INSERT INTO invocation_prereq_invocation (invocation_id, required_invocation_id) VALUES (?, ?)',
      [invocationId, await requiredReference(port, 'invocation', required, sourceId)],
    );
  }
  await port.run('DELETE FROM invocation_prereq_subclass WHERE invocation_id = ?', [
    invocationId,
  ]);
  for (const subclass of invocation.subclassPrereqs ?? []) {
    await port.run(
      'INSERT INTO invocation_prereq_subclass (invocation_id, subclass_id) VALUES (?, ?)',
      [invocationId, await requiredReference(port, 'subclass', subclass, sourceId)],
    );
  }
  await port.run('DELETE FROM invocation_effect WHERE invocation_id = ?', [invocationId]);
  for (const effect of invocation.effects ?? []) {
    const effectId = ids.effects.get(effect.key);
    if (effectId === undefined) continue;
    await port.run(
      'INSERT INTO invocation_effect (invocation_id, effect_id) VALUES (?, ?)',
      [invocationId, effectId],
    );
  }
  await port.run('DELETE FROM invocation_spell WHERE invocation_id = ?', [invocationId]);
  for (const free of invocation.freeSpells ?? []) {
    await port.run(
      `INSERT INTO invocation_spell (invocation_id, spell_id, interval, resource_id, maximum_dice)
       VALUES (?, ?, ?, ?, ?)`,
      [
        invocationId,
        await requiredReference(port, 'spell', free.spell, sourceId),
        free.interval,
        free.resource === undefined
          ? null
          : await requiredReference(port, 'resource', free.resource, sourceId),
        bool(free.maximumDice ?? false),
      ],
    );
  }
}

async function writeSatellites(
  port: ImportSession,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
  features: readonly FeatureEntry[],
  effects: readonly PackEffect[],
  blockers: string[],
): Promise<void> {
  for (const background of file.backgrounds ?? []) {
    await writeBackgroundSatellites(port, background, ids, sourceId);
  }
  for (const classEntry of file.classes ?? []) {
    await writeClassSatellites(port, classEntry, ids, sourceId, blockers);
  }
  await writeSpellClassLists(port, file, sourceId, ids);
  for (const subclass of file.subclasses ?? []) {
    await writeSubclassSatellites(port, subclass, ids, sourceId);
  }
  for (const feat of file.feats ?? []) {
    await writeFeatSatellites(port, feat, ids, sourceId);
  }
  for (const entry of features) {
    await writeFeatureAndOptionSatellites(port, entry.feature, ids, sourceId);
  }
  for (const spell of file.spells ?? []) {
    await writeSpellSatellites(port, spell, ids);
  }
  for (const effect of effects) {
    await writeEffectSatellites(port, effect, ids, sourceId);
  }
  for (const invocation of file.invocations ?? []) {
    await writeInvocationSatellites(port, invocation, ids, sourceId);
  }
  await writeAmmunitionMarkers(port, file, ids);
  for (const item of file.items ?? []) {
    await writeItemSatellites(port, item, ids, sourceId);
  }
}

/**
 * A feature whose choice switched from named child features to named options
 * (Metamagic moved from `feature_option` to `metamagic`). The character's old
 * pick is the only row that still points at the retired child feature, so it is
 * rewritten to the option of the same name before the removal check runs.
 */
async function rescueRewrittenOptionPicks(
  port: ImportSession,
  sourceId: number,
  file: PackFile,
  features: readonly FeatureEntry[],
): Promise<void> {
  const picks = await port.all<{
    character_id: number;
    feature_id: number;
    choice_key: string;
    pick_no: number;
    option_name: string;
    owner_feature_slug: string;
  }>(
    `SELECT cfc.character_id, cfc.feature_id, cfc.choice_key, cfc.pick_no,
            opt.name AS option_name, own.slug AS owner_feature_slug
       FROM character_feature_choice cfc
       JOIN feature opt ON opt.id = cfc.option_feature_id
       JOIN feature own ON own.id = cfc.feature_id
      WHERE opt.source_id = ?`,
    [sourceId],
  );
  if (picks.length === 0) return;

  const metamagics = new Map((file.metamagics ?? []).map((row) => [row.key, row.name]));
  const named = new Map<string, { ref: string; name: string }[]>();
  for (const { feature } of features) {
    for (const choice of feature.choices ?? []) {
      if (choice.kind === 'feature_option') continue;
      const options = (choice.options ?? [])
        .filter((option): option is { metamagic: string } => 'metamagic' in option)
        .map((option) => ({
          ref: `${file.source.key}/${option.metamagic}`,
          name: metamagics.get(option.metamagic) ?? '',
        }));
      if (options.length > 0) named.set(`${feature.key}|${choice.key}`, options);
    }
  }

  for (const pick of picks) {
    const options = named.get(`${pick.owner_feature_slug}|${pick.choice_key}`);
    if (options === undefined) continue;
    const match = options.find((option) => option.name === pick.option_name);
    if (match === undefined) continue;
    await port.run(
      `UPDATE character_feature_choice
          SET option_feature_id = NULL, value_text = ?
        WHERE character_id = ? AND feature_id = ? AND choice_key = ? AND pick_no = ?`,
      [match.ref, pick.character_id, pick.feature_id, pick.choice_key, pick.pick_no],
    );
  }
}

/** A replace keeps a row a character still uses. The new version can add
 *  options and rewrite everything else, but it cannot silently discard the
 *  content a saved character points at. The kept row is reported as a warning,
 *  not a blocker, so a content update lands. */
async function deleteRemoved(
  port: ImportSession,
  sourceId: number,
  file: PackFile,
): Promise<{ table: KeyedTable; slug: string }[]> {
  const declared = declaredKeys(file);
  const kept: { table: KeyedTable; slug: string }[] = [];
  const inUse = new Set(
    (await usagesOfRemovedRows(port, sourceId, declared)).map(
      ({ table, slug }) => `${table}\u0000${slug}`,
    ),
  );
  // Flush the writes before the removals, so one refused DELETE cannot take a
  // batch of new rows down with it.
  await port.flush();

  for (const table of KEYED_TABLES) {
    const rows = await port.all<{ id: number; slug: string }>(
      `SELECT id, slug FROM "${table}" WHERE source_id = ?`,
      [sourceId],
    );
    const keep = declared.get(table);
    for (const row of rows) {
      if (keep?.has(row.slug)) continue;
      if (inUse.has(`${table}\u0000${row.slug}`)) {
        kept.push({ table, slug: row.slug });
        continue;
      }
      try {
        await port.run(`DELETE FROM "${table}" WHERE id = ?`, [row.id]);
        // Flush here so a foreign-key refusal names this row and the next
        // delete starts from a clean batch.
        await port.flush();
      } catch {
        kept.push({ table, slug: row.slug });
        continue;
      }
      port.forget(table, sourceId, row.slug);
    }
  }
  return kept;
}

export async function importPack(
  port: DatabasePort,
  input: unknown,
  options: ImportOptions = {},
  onProgress?: ImportProgressHandler,
  t: Translate = defaultTranslate,
): Promise<ImportResult> {
  const startedAt = Date.now();
  const session = new ImportSession(port, t);
  const progress = new ImportProgressReporter(
    IMPORT_STEPS,
    () => session.rowsWritten,
    onProgress,
  );
  session.onFlush = () => progress.tick();
  progress.start(t({ key: 'pack.progress.reading' }));
  const { file, warnings } = await validatePack(new ReadOncePort(port), input, t);
  const existing = await findPackSource(port, file.source.key);
  const slug = await targetSlugFor(port, file, existing, options, t);
  const replacesExisting = existing !== undefined && existing.slug === slug;

  await port.exec('BEGIN');
  try {
    const sourceId = await upsertPackSource(session, file.source, existing, slug);
    session.rememberSource(slug, sourceId);
    session.setSourceId(sourceId);
    if (!replacesExisting) {
      // A new source owns no child rows yet, so the importer's DELETE-then-
      // rewrite pattern can skip every DELETE and still write the same rows.
      session.skipChildDeletes();
    }
    if (options.mode === 'keep-both' && existing) {
      await markSuperseded(session, existing.id, sourceId);
    }

    const features = collectFeatures(file);
    const effects = collectEffects(file, features);
    const ids = await writeContent(session, file, sourceId, features, effects, progress);

    const blockers: string[] = [];
    await progress.step(t({ key: 'pack.progress.writingOwners' }), () =>
      writeSatellites(session, file, sourceId, ids, features, effects, blockers),
    );
    if (replacesExisting) {
      await rescueRewrittenOptionPicks(session, sourceId, file, features);
    }
    if (blockers.length > 0) throw new PackImportError(blockers);

    // A brand-new source owns no rows yet, so there is nothing to remove. This
    // is the first-launch path, where walking every keyed table would only ask
    // the database twenty times for an empty answer.
    const kept = replacesExisting
      ? await progress.step(t({ key: 'pack.progress.removing' }), () =>
          deleteRemoved(session, sourceId, file),
        )
      : [];
    for (const row of kept) {
      warnings.push(
        t({
          key: 'pack.import.keptInUse',
          values: { table: tableName(row.table, t), slug: row.slug },
        }),
      );
    }
    await session.flush();
    await port.exec('COMMIT');
    progress.finish(t({ key: 'pack.progress.done' }));
    return {
      sourceId,
      sourceSlug: slug,
      warnings,
      counts: session.counts(),
      rowsWritten: session.rowsWritten,
      elapsedMs: Date.now() - startedAt,
    };
  } catch (error) {
    await port.exec('ROLLBACK');
    throw error;
  }
}
