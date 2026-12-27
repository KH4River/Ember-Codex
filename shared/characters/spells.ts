import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type {
  Character,
  CharacterCantrip,
  CharacterFeatureChoice,
  CharacterSpell,
  ClassChoice,
  ClassLevelCount,
  ClassOptions,
  FeatureDetail,
  PreparedCount,
  SpellChoice,
  SpellSlotCount,
  SubclassChoice,
} from '../models/Character';
import type { AbilityCode, Ref } from '../models/ContentPack';
import { classFeaturesKept } from './creationReplacement';

type Translate = (message: MessageRef) => string;

const defaultTranslate: Translate = (message) => translate(EN, message);

/** What one class level allows a caster to know and prepare, and the slots it
 *  can spend. The 2024 tables publish a prepared total that already includes
 *  the casting-ability modifier, so the value is read as-is. */

export interface SpellPlan {
  className: string;
  cantripCap: number;
  preparedCap: number;
  maxSpellLevel: number;
  /** The class keeps a spellbook, so preparing a spell needs a book pick. */
  spellbook: boolean;
  /** The slots a character of this class level has, by slot level. */
  slots: SpellSlotCount[];
}

export interface SpellSelection {
  spells: CharacterSpell[];
  cantrips: CharacterCantrip[];
}

/** A spell pick with the class that owns the feature granting it. */
export interface SpellPickGrant {
  feature: Ref;
  spell: Ref;
  kind: 'spell' | 'spellbook';
  class: Ref;
}

/** Projects feature spell picks by the spell's own level: a cantrip goes to
 *  `cantrips`, a leveled spell to `spells`. A `spell` pick is granted and does
 *  not count against the class's cap; a `spellbook` pick is an unprepared book
 *  row. Rows the player owns are left alone, and a spell already held on the
 *  same class is not written twice. */
export function projectSpellPicks(
  picks: readonly SpellPickGrant[],
  spells: readonly CharacterSpell[],
  cantrips: readonly CharacterCantrip[],
  levelOf: (spell: Ref) => number | undefined,
): SpellSelection {
  const nextSpells = spells.filter((row) => row.granted !== true);
  const nextCantrips = cantrips.filter((row) => row.granted !== true);
  for (const pick of picks) {
    const level = levelOf(pick.spell);
    if (level === undefined) {
      // The list that knows the spell has not arrived, so its row stays.
      nextSpells.push(...spells.filter((row) => row.granted === true && isRowOf(row, pick)));
      nextCantrips.push(...cantrips.filter((row) => row.granted === true && isRowOf(row, pick)));
      continue;
    }
    if (level === 0) {
      addCantripPick(nextCantrips, pick);
      continue;
    }
    addSpellPick(nextSpells, pick);
  }
  return { spells: nextSpells, cantrips: nextCantrips };
}

function isRowOf(row: { spell: Ref; class: Ref }, pick: SpellPickGrant): boolean {
  return row.spell === pick.spell && row.class === pick.class;
}

function addCantripPick(
  cantrips: CharacterCantrip[],
  pick: SpellPickGrant,
): void {
  if (cantrips.some((row) => row.spell === pick.spell && row.class === pick.class)) {
    return;
  }
  const row: CharacterCantrip = { spell: pick.spell, class: pick.class };
  if (pick.kind === 'spell') row.granted = true;
  cantrips.push(row);
}

function addSpellPick(
  spells: CharacterSpell[],
  pick: SpellPickGrant,
): void {
  const existing = spells.find(
    (row) => row.spell === pick.spell && row.class === pick.class,
  );
  if (pick.kind === 'spellbook') {
    if (existing === undefined) {
      spells.push({
        spell: pick.spell,
        class: pick.class,
        prepared: false,
        inSpellbook: true,
      });
      return;
    }
    if (!existing.inSpellbook) {
      spells[spells.indexOf(existing)] = { ...existing, inSpellbook: true };
    }
    return;
  }
  if (existing !== undefined) return;
  spells.push({
    spell: pick.spell,
    class: pick.class,
    prepared: false,
    inSpellbook: false,
    granted: true,
  });
}

export function buildSpellPlan(
  choice: ClassChoice,
  level: number,
  subclass?: SubclassChoice,
): SpellPlan {
  const classSlots = slotsAt(choice.spellSlots, level);
  const subclassSlots = slotsAt(subclass?.spellSlots ?? [], level);
  const slots = mergeSlots(classSlots, subclassSlots);
  const maxSpellLevel = slots.reduce(
    (highest, slot) => Math.max(highest, slot.slotLevel),
    0,
  );
  return {
    className: choice.name,
    cantripCap:
      latestCantripCount(choice.cantripCounts, level) +
      latestCantripCount(subclass?.cantripCounts ?? [], level),
    preparedCap: Math.max(
      0,
      latestPreparedCount(choice.preparedCounts, level) +
        latestPreparedCount(subclass?.preparedCounts ?? [], level),
    ),
    maxSpellLevel,
    spellbook: declaresSpellbook([
      ...classFeaturesKept(choice, subclass ?? null, level),
      ...(subclass?.features ?? []),
    ]),
    slots,
  };
}

/** A Wizard keeps a book apart from the spells prepared today. The pack says
 *  so with a `spellbook` choice on the feature that opens it. */
export function declaresSpellbook(features: readonly FeatureDetail[]): boolean {
  return features.some((feature) =>
    (feature.choices ?? []).some((choice) => choice.kind === 'spellbook'),
  );
}

/** The spells a character's `spellbook` picks name. A `spell` choice is a
 *  different grant and does not enter the book. */
export function spellbookPicks(
  choices: readonly CharacterFeatureChoice[],
  features: readonly FeatureDetail[],
): Ref[] {
  const refs: Ref[] = [];
  for (const feature of features) {
    const keys = new Set(
      (feature.choices ?? [])
        .filter((choice) => choice.kind === 'spellbook')
        .map((choice) => choice.key),
    );
    if (keys.size === 0) continue;
    for (const pick of choices) {
      if (pick.feature !== feature.ref || !keys.has(pick.choiceKey)) continue;
      if ('spell' in pick.payload) refs.push(pick.payload.spell);
    }
  }
  return refs;
}

/** How many stored cantrips and prepared spells may be replaced now. */
export interface SpellChanges {
  cantrips: 'none' | 'one' | 'any';
  prepared: 'none' | 'one' | 'any';
}

/** What a spell change may not take away: what a feature granted and, once the
 *  class has made the changes it is allowed, its other stored spells. A spell
 *  already given up stays free, so the player can take it back. */
export function lockedSpells(
  character: Character,
  classRef: Ref,
  allowed: SpellChanges,
  replaced: { cantrips: readonly Ref[]; prepared: readonly Ref[] },
): Ref[] {
  const cantrips = character.cantrips.filter((row) => row.class === classRef);
  const prepared = character.spells.filter((row) => row.class === classRef && row.prepared);
  return [
    ...lockedRows(cantrips, allowed.cantrips, replaced.cantrips),
    ...lockedRows(prepared, allowed.prepared, replaced.prepared),
  ];
}

function lockedRows(
  rows: readonly { spell: Ref; granted?: boolean }[],
  allowed: SpellChanges['prepared'],
  replaced: readonly Ref[],
): Ref[] {
  const locks = (ref: Ref): boolean => {
    if (allowed === 'none') return true;
    return allowed === 'one' && replaced.length > 0 && !replaced.includes(ref);
  };
  return rows.filter((row) => row.granted === true || locks(row.spell)).map((row) => row.spell);
}

/** The class's casting ability, or the subclass's when the class has none.
 *  Eldritch Knight and Arcane Trickster are the latter case. */
export function spellcastingAbilityFor(
  choice: ClassChoice,
  subclass: SubclassChoice | undefined,
): AbilityCode | null {
  return choice.spellcastingAbility ?? subclass?.spellcastingAbility ?? null;
}

/** The subclass without the spells of the options the player did not pick:
 *  a Circle of the Land Druid has the spells of one land. */
export function withPickedGrants(
  subclass: SubclassChoice,
  picks: readonly CharacterFeatureChoice[],
): SubclassChoice {
  const picked = new Set<Ref>();
  for (const pick of picks) {
    if ('feature' in pick.payload) picked.add(pick.payload.feature);
  }
  return {
    ...subclass,
    grantedSpells: subclass.grantedSpells.filter(
      ({ option }) => option === undefined || picked.has(option),
    ),
  };
}

/** The class list plus the subclass's own list, with duplicate refs folded so
 *  a spell that appears in both is still offered once. */
export function optionsWithSubclassSpells(
  options: ClassOptions,
  subclass: SubclassChoice | undefined,
): ClassOptions {
  const extra = subclass?.spells ?? [];
  if (extra.length === 0) return options;
  const spells = new Map<Ref, SpellChoice>(
    options.spells.map((spell) => [spell.ref, spell]),
  );
  for (const spell of extra) spells.set(spell.ref, spell);
  return { ...options, spells: [...spells.values()] };
}

/** Magical Secrets: from each pool's class level, the levelled spells of the
 *  pooled class lists join the class's own. Cantrips are not prepared spells,
 *  so they stay on the class's own list. A spell on both lists is offered once,
 *  from the class's own. A pooled class whose list is not installed adds
 *  nothing. */
export function withPreparedPool(
  options: ClassOptions,
  classLevel: number,
  listFor: (classRef: Ref) => ClassOptions | undefined,
): ClassOptions {
  const pools = (options.preparedPool ?? []).filter((pool) => pool.level <= classLevel);
  if (pools.length === 0) return options;
  const spells = new Map<Ref, SpellChoice>(
    options.spells.map((spell) => [spell.ref, spell]),
  );
  for (const pool of pools) {
    for (const spell of listFor(pool.classRef)?.spells ?? []) {
      if (spell.level > 0 && !spells.has(spell.ref)) spells.set(spell.ref, spell);
    }
  }
  return { ...options, spells: [...spells.values()] };
}

/** A spell-casting subclass adds to its class's slots. The tables are rows per
 *  level, so the counts at the same slot level are summed. */
function mergeSlots(
  classSlots: readonly SpellSlotCount[],
  subclassSlots: readonly SpellSlotCount[],
): SpellSlotCount[] {
  if (subclassSlots.length === 0) return [...classSlots];
  if (classSlots.length === 0) return [...subclassSlots];
  const level = Math.max(classSlots[0].level, subclassSlots[0].level);
  const counts = new Map<number, number>();
  for (const slot of [...classSlots, ...subclassSlots]) {
    counts.set(slot.slotLevel, (counts.get(slot.slotLevel) ?? 0) + slot.count);
  }
  return [...counts.entries()]
    .sort(([left], [right]) => left - right)
    .map(([slotLevel, count]) => ({ level, slotLevel, count }));
}

/** Rows are per class level, so the highest row reached is the allowance. */
function latestCantripCount(rows: readonly ClassLevelCount[], level: number): number {
  let best: ClassLevelCount | null = null;
  for (const row of rows) {
    if (row.level > level) continue;
    if (best === null || row.level > best.level) best = row;
  }
  return best?.count ?? 0;
}

/** One row per class level; the highest level reached is this class's prepared
 *  total. The sheet stores totals, so nothing is summed. */
function latestPreparedCount(rows: readonly PreparedCount[], level: number): number {
  let best: PreparedCount | null = null;
  for (const row of rows) {
    if (row.level > level) continue;
    if (best === null || row.level > best.level) best = row;
  }
  return best?.maxPrepared ?? 0;
}

function slotsAt(rows: readonly SpellSlotCount[], level: number): SpellSlotCount[] {
  let reached = 0;
  for (const row of rows) {
    if (row.level <= level) reached = Math.max(reached, row.level);
  }
  const counts = new Map<number, number>();
  for (const row of rows) {
    if (row.level !== reached) continue;
    counts.set(row.slotLevel, (counts.get(row.slotLevel) ?? 0) + row.count);
  }
  return [...counts.entries()]
    .sort(([left], [right]) => left - right)
    .map(([slotLevel, count]) => ({ level: reached, slotLevel, count }));
}

/** The stored rows against the level's limits. Missing choices are a draft,
 *  not an error; an overfilled list is. */
export function spellPlanProblems(
  plan: SpellPlan,
  spells: readonly CharacterSpell[],
  cantrips: readonly CharacterCantrip[],
  classRef: Ref,
  t: Translate = defaultTranslate,
): string[] {
  const problems: string[] = [];
  const classCantrips = cantrips.filter(
    (entry) => entry.class === classRef && entry.granted !== true,
  );
  if (classCantrips.length > plan.cantripCap) {
    problems.push(
      t({
        key: 'problem.spell.cantripCap',
        values: {
          cap: plan.cantripCap,
          class: plan.className,
          count: classCantrips.length,
        },
      }),
    );
  }
  const prepared = spells.filter(
    (entry) =>
      entry.class === classRef && entry.prepared && entry.granted !== true,
  ).length;
  if (prepared > plan.preparedCap) {
    problems.push(
      t({
        key: 'problem.spell.preparedCap',
        values: {
          cap: plan.preparedCap,
          class: plan.className,
          count: prepared,
        },
      }),
    );
  }
  if (plan.spellbook) {
    for (const row of spells.filter(
      (entry) =>
        entry.class === classRef &&
        entry.prepared &&
        entry.granted !== true &&
        !entry.inSpellbook,
    )) {
      problems.push(
        t({
          key: 'problem.spell.notInBook',
          values: { spell: row.spell, class: plan.className },
        }),
      );
    }
  }
  return problems;
}

/** Rows must name a spell the class lists, a cantrip must be a cantrip, and a
 *  prepared spell must not exceed the highest slot the level has. */
export function spellContentProblems(
  plan: SpellPlan,
  spells: readonly CharacterSpell[],
  cantrips: readonly CharacterCantrip[],
  classRef: Ref,
  options: ClassOptions,
  t: Translate = defaultTranslate,
): string[] {
  const problems: string[] = [];
  const listed = new Map(options.spells.map((spell) => [spell.ref, spell]));

  for (const row of cantrips.filter((entry) => entry.class === classRef)) {
    if (row.granted === true) continue;
    const spell = listed.get(row.spell);
    if (spell === undefined) {
      problems.push(
        t({
          key: 'problem.spell.notListedCantrip',
          values: { class: plan.className, spell: row.spell },
        }),
      );
      continue;
    }
    if (spell.level !== 0) {
      problems.push(
        t({
          key: 'problem.spell.notCantrip',
          values: { class: plan.className, spell: row.spell },
        }),
      );
    }
  }

  for (const row of spells.filter((entry) => entry.class === classRef)) {
    if (row.granted === true) continue;
    const spell = listed.get(row.spell);
    if (spell === undefined) {
      problems.push(
        t({ key: 'problem.spell.notListed', values: { class: plan.className, spell: row.spell } }),
      );
      continue;
    }
    if (spell.level === 0) {
      problems.push(
        t({ key: 'problem.spell.cantripPrepared', values: { spell: row.spell } }),
      );
      continue;
    }
    if (plan.maxSpellLevel === 0) {
      problems.push(
        t({
          key: 'problem.spell.noSlots',
          values: { spell: row.spell, class: plan.className },
        }),
      );
      continue;
    }
    if (spell.level > plan.maxSpellLevel) {
      problems.push(
        t({
          key: 'problem.spell.tooHigh',
          values: { class: plan.className, max: plan.maxSpellLevel, spell: row.spell },
        }),
      );
    }
  }
  return problems;
}

/** Drops the rows the new level no longer allows and keeps the legal ones.
 *  Other classes' rows are untouched, so multiclass data cannot be lost by a
 *  single class's level change. A book class drops a prepared spell its picks
 *  do not name, unless the book is still empty: an imported file that predates
 *  the split keeps its rows until the player builds a book. */
export function syncSpells(
  plan: SpellPlan,
  options: ClassOptions,
  spells: readonly CharacterSpell[],
  cantrips: readonly CharacterCantrip[],
  classRef: Ref,
  book: readonly Ref[] = [],
): SpellSelection {
  const listed = new Map(options.spells.map((spell) => [spell.ref, spell]));
  const inBook = new Set(book);
  const cantrip = (ref: Ref): boolean => listed.get(ref)?.level === 0;
  const leveled = (ref: Ref): boolean => {
    const spell = listed.get(ref);
    if (spell === undefined) return false;
    return spell.level > 0 && spell.level <= plan.maxSpellLevel;
  };

  const grantedCantrips = cantrips.filter(
    (entry) => entry.class === classRef && entry.granted === true,
  );
  const keptCantrips = cantrips
    .filter(
      (entry) =>
        entry.class === classRef &&
        entry.granted !== true &&
        cantrip(entry.spell),
    )
    .slice(0, plan.cantripCap);
  let prepared = 0;
  const keptSpells: CharacterSpell[] = [];
  for (const row of spells) {
    if (row.class !== classRef) continue;
    if (row.granted === true) {
      keptSpells.push(row);
      continue;
    }
    if (!leveled(row.spell)) continue;
    if (!row.prepared) {
      keptSpells.push(row);
      continue;
    }
    if (plan.spellbook && inBook.size > 0 && !inBook.has(row.spell)) continue;
    if (prepared >= plan.preparedCap) continue;
    prepared += 1;
    keptSpells.push(row);
  }

  return {
    spells: [
      ...spells.filter((entry) => entry.class !== classRef),
      ...keptSpells,
    ],
    cantrips: [
      ...cantrips.filter((entry) => entry.class !== classRef),
      ...grantedCantrips,
      ...keptCantrips,
    ],
  };
}
