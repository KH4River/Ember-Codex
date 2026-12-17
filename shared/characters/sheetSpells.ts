import { spellCastAt } from './actions';
import { signed } from './derive';
import { canAct } from './sheetHp';
import { appendLogs, logMessage } from './sheetLog';
import { damageForStep, healStepAt, withDamageBonus, withDamageType } from './sheetOutcomes';
import { spellStep, type PlayStep } from './sheetPlay';
import { adjustResource, resourceMax, usesText } from './sheetResources';
import { hitText } from './sheetRolls';
import { damageLabel } from './sheetText';
import {
  resourceForAction,
  slotLevels,
  slotRows,
  spellActionFor,
  spellGroupsByLevel,
  type SlotRow,
} from './sheetViews';
import { abilityShortLabel } from '../i18n/vocabulary';
import type { AbilityCode } from '../models/ContentPack';
import type {
  ActionDetail,
  ActionStep,
  SheetData,
  SheetDerived,
  SheetMetamagicContent,
  SheetSpellContent,
} from '../models/Sheet';
import type { Translate } from '../packs/diagnostics';

/** A spell and what casting it has to ask. */
export interface SpellCast {
  spell: SheetSpellContent;
  action: ActionDetail;
  needsSlot: boolean;
  /** The levels that still have a slot to cast it with. */
  castLevels: number[];
}

export interface SpellListRow {
  key: string;
  spell: SheetSpellContent;
  /** Null when nothing casts the spell, so the row is only its text. */
  cast: SpellCast | null;
}

export interface SpellSection {
  /** Null for the pact slots, which are a pool and not a list. */
  level: number | null;
  label: string;
  slots: SlotRow[];
  rows: SpellListRow[];
}

/** What the Spells view lists: the pact slots, then one section per level. */
export function spellList(sheet: SheetData, t: Translate): SpellSection[] {
  const levels = spellGroupsByLevel(sheet, null, t).map((group) => ({
    level: group.level,
    label: group.label,
    slots: slotsOf(sheet, 'spellcasting', group.level),
    rows: group.rows.map((row) => ({
      key: row.key,
      spell: row.spell,
      cast: castOf(sheet, row.spell),
    })),
  }));
  return [...pactSection(sheet, t), ...levels];
}

function slotsOf(sheet: SheetData, pool: SlotRow['pool'], level: number): SlotRow[] {
  return slotRows(sheet).filter((slot) => slot.pool === pool && slot.level === level);
}

function pactSection(sheet: SheetData, t: Translate): SpellSection[] {
  const slots = slotRows(sheet).filter((slot) => slot.pool === 'pact' && slot.max > 0);
  if (slots.length === 0) return [];
  return [{ level: null, label: t({ key: 'mobile.pactSlots' }), slots, rows: [] }];
}

function castOf(sheet: SheetData, spell: SheetSpellContent): SpellCast | null {
  const action = spellActionFor(sheet, spell);
  if (action === null) return null;
  const pool = action.slotPool ?? null;
  const needsSlot = pool !== null && (action.slotLevel ?? 0) > 0;
  const castLevels = slotLevels(sheet, action).filter((level) =>
    slotsOf(sheet, pool ?? 'spellcasting', level).some((slot) => slot.spent < slot.max)
  );
  return { spell, action, needsSlot, castLevels };
}

/** The spell an action casts, so a row in Actions asks what Spells would. */
export function spellCastFor(sheet: SheetData, action: ActionDetail): SpellCast | null {
  if (action.source !== 'spell') return null;
  const spell = sheet.spells.find((entry) => spellActionFor(sheet, entry)?.ref === action.ref);
  if (spell === undefined) return null;
  return castOf(sheet, spell);
}

/** A ritual takes ten minutes longer and spends nothing. Null for a spell
 *  without the Ritual tag, one that costs nothing to cast anyway, or a row
 *  that casts it with a higher slot, which a ritual has none of. */
export function ritualPlay(cast: SpellCast, level: number): PlayStep | null {
  if (!cast.spell.ritual || cast.action.costs.length === 0) return null;
  if (level !== cast.spell.level) return null;
  const type = cast.spell.damageTypeChoices?.[0] ?? null;
  const play = spellStep(cast.action, cast.spell.level, cast.spell.level, type);
  if (play === null) return null;
  return { ...play, action: { ...play.action, costs: [] } };
}

/** The type a spell with a choice has before one is picked. */
export function defaultDamageType(sheet: SheetData, action: ActionDetail): string | null {
  return spellCastFor(sheet, action)?.spell.damageTypeChoices?.[0] ?? null;
}

export interface CastChoice {
  cast: SpellCast;
  level: number;
  damageType: string | null;
  metamagic?: SheetMetamagicContent | null;
}

/** What the cast question opens on: the wanted level while it has a slot. */
export function castChoice(cast: SpellCast, level: number, damageType: string | null): CastChoice {
  return { cast, level: castLevelFor(cast.castLevels, level), damageType };
}

export function choicePlay({ cast, level, damageType }: CastChoice): PlayStep | null {
  return spellStep(cast.action, cast.spell.level, level, damageType);
}

/** A slot is needed and no level has one. */
export function noSlots(cast: SpellCast): boolean {
  return cast.needsSlot && cast.castLevels.length === 0;
}

/** A slot is needed and this level has none. */
export function noSlotAt(cast: SpellCast, level: number): boolean {
  return cast.needsSlot && !cast.castLevels.includes(level);
}

/** The level the cast sheet opens on. */
export function castLevelFor(castLevels: number[], wanted: number): number {
  if (castLevels.includes(wanted)) return wanted;
  return castLevels[0] ?? wanted;
}

/** `asksFirst`, or a Metamagic option to pick: for the view whose one cast
 *  question offers them. */
export function asksBeforeCast(cast: SpellCast): boolean {
  return asksFirst(cast) || (cast.action.metamagics?.length ?? 0) > 0;
}

/** Whether casting has a question to ask before the dice. */
export function asksFirst(cast: SpellCast): boolean {
  return cast.needsSlot || (cast.spell.damageTypeChoices?.length ?? 0) > 0;
}

export interface SpellRoll {
  cast: ActionDetail;
  step: ActionStep;
  text: string;
}

type Casting = SheetDerived['spellcasting'];

export interface CastingLine {
  key: string;
  name: string;
  ability: string;
  saveDc: string;
  attack: string;
}

/** What each casting class casts with. */
export function castingLines(casting: Casting, t: Translate): CastingLine[] {
  return casting.map((row) => ({
    key: row.class,
    name: row.className,
    ability: abilityShortLabel(row.ability, row.ability, t),
    saveDc: t({ key: 'sheet.saveDc', values: { dc: row.saveDc } }),
    attack: t({ key: 'sheet.attack', values: { bonus: signed(row.attackBonus) } }),
  }));
}

export function spellSource(sheet: SheetData, spell: SheetSpellContent, t: Translate): string {
  if (spell.granted) return t({ key: 'sheet.group.granted' });
  const name = sheet.classes.find((entry) => entry.ref === spell.classRef)?.name;
  if (name === undefined) return t({ key: 'sheet.noClass' });
  return name;
}

/** Concentration and Ritual, those that apply. */
export function spellTags(spell: SheetSpellContent, t: Translate): string[] {
  const tags: string[] = [];
  if (spell.concentration) tags.push(t({ key: 'sheet.concentration' }));
  if (spell.ritual) tags.push(t({ key: 'sheet.ritual' }));
  return tags;
}

/** The attack bonus or the DC the spell forces; null when neither. A save
 *  spell's DC is its class's, not the step's. */
export function spellHit(
  sheet: SheetData,
  casting: Casting,
  spell: SheetSpellContent,
  t: Translate
): string | null {
  const action = spellActionFor(sheet, spell);
  if (action !== null) {
    const hit = hitText(sheet, action, t);
    if (hit !== null) return hit;
  }
  if (spell.attack !== null) return signed(spell.attack.bonus);
  if (spell.save === null || casting.length === 0) return null;
  return saveText(casting, spell, spell.save.ability, t);
}

/** "14 CON", or the ability alone when no class sets a DC. */
function saveText(
  casting: Casting,
  spell: SheetSpellContent,
  ability: AbilityCode,
  t: Translate
): string {
  const short = abilityShortLabel(ability, ability, t);
  const own = casting.find((row) => row.class === spell.classRef);
  const dc = own?.saveDc ?? casting[0]?.saveDc;
  if (dc === undefined) return short;
  return t({ key: 'sheet.dcWithAbility', values: { dc, ability: short } });
}

/** The spell's action as cast at a row's level. */
function castAtRow(
  sheet: SheetData,
  spell: SheetSpellContent,
  level: number,
  damageType: string | null
): ActionDetail | null {
  const action = spellActionFor(sheet, spell);
  if (action === null) return null;
  const typed = withDamageType(action, damageType);
  if (level <= spell.level) return typed;
  return spellCastAt(typed, level);
}

/** `step` is the first damage step; `text` joins every one, with the type. */
export function spellDamage(
  sheet: SheetData,
  spell: SheetSpellContent,
  level: number,
  damageType: string | null,
  t: Translate
): SpellRoll | null {
  const cast = castAtRow(sheet, spell, level, damageType);
  if (cast === null) return null;
  const steps = cast.steps.filter((step) => step.damage.length > 0);
  if (steps.length === 0) return null;
  let text = steps.map(damageForStep).join(' + ');
  if (damageType !== null) text = `${text} (${damageLabel(damageType, t)})`;
  return { cast, step: steps[0], text };
}

/** The dice a spell deals apart from its cast, such as on passing through a
 *  wall; null when it has none. */
export function spellSeparate(
  sheet: SheetData,
  casting: Casting,
  spell: SheetSpellContent,
  level: number,
  damageType: string | null,
  t: Translate
): SpellRoll | null {
  const cast = castAtRow(sheet, spell, level, damageType);
  const step = cast?.separateDamage;
  if (cast === null || step === undefined) return null;
  const dice = damageForStep(step);
  if (step.ability === null) return { cast, step, text: dice };
  // The DC and its ability wrap together on a narrow column.
  const save = saveText(casting, spell, step.ability, t).replace(' ', '\u00a0');
  return { cast, step, text: `${dice} · ${save}` };
}

export function spellHeal(
  sheet: SheetData,
  spell: SheetSpellContent,
  level: number,
  t: Translate
): SpellRoll | null {
  const action = spellActionFor(sheet, spell);
  if (action === null) return null;
  const found = healStepAt(action, spell.level, level);
  if (found === null) return null;
  const dice = withDamageBonus(found.step.dice ?? '', found.step.damageBonus);
  let key: 'sheet.spell.healing' | 'sheet.spell.tempHp' = 'sheet.spell.healing';
  if (found.step.temporary) key = 'sheet.spell.tempHp';
  return { ...found, text: t({ key, values: { dice } }) };
}

/** The row's healing rolled again, spending nothing. */
export function healAgain(roll: SpellRoll): PlayStep {
  return { action: { ...roll.cast, costs: [] }, step: roll.step, effects: [] };
}

/** A roll a spell row offers beside its cast: damage on its own, or healing
 *  rolled again. */
export type SpellExtra = { text: string; damage: SpellRoll } | { text: string; again: PlayStep };

export function spellExtras(cells: SpellCells, t: Translate): SpellExtra[] {
  const extras: SpellExtra[] = [];
  const { damage, separate, heal } = cells;
  if (damage !== null) extras.push({ text: damage.text, damage });
  if (separate !== null) {
    const text = t({ key: 'sheet.spell.passThrough', values: { dice: separate.text } });
    extras.push({ text, damage: separate });
  }
  if (heal !== null) extras.push({ text: heal.text, again: healAgain(heal) });
  return extras;
}

/** A spell's free-cast uses, when its action spends a resource. The count is a
 *  tracker: casting at zero is still allowed. */
export function spellUses(sheet: SheetData, spell: SheetSpellContent): string | null {
  const action = spellActionFor(sheet, spell);
  if (action === null) return null;
  const resource = resourceForAction(sheet, action);
  if (resource === null) return null;
  const max = resourceMax(sheet, resource);
  if (max === null) return null;
  return usesText(max, resource.spent);
}

/** Everything a spell row prints and rolls at the level it is listed at. */
export interface SpellCells {
  source: string;
  tags: string[];
  uses: string | null;
  hit: string | null;
  damage: SpellRoll | null;
  separate: SpellRoll | null;
  heal: SpellRoll | null;
  /** Casting it as a ritual, which needs no slot. */
  ritual: PlayStep | null;
  /** The row cannot be cast now. */
  blocked: boolean;
}

export function spellCells(
  sheet: SheetData,
  casting: Casting,
  spell: SheetSpellContent,
  level: number,
  damageTypeOf: (ref: string) => string | null,
  t: Translate
): SpellCells {
  const action = spellActionFor(sheet, spell);
  let damageType: string | null = null;
  let cast: SpellCast | null = null;
  if (action !== null) {
    damageType = damageTypeOf(action.ref);
    cast = castOf(sheet, spell);
  }
  const spent = cast !== null && noSlotAt(cast, level);
  let ritual: PlayStep | null = null;
  if (cast !== null) ritual = ritualPlay(cast, level);
  const tags = spellTags(spell, t);
  if (spent) tags.push(t({ key: 'mobile.noSlots' }));
  return {
    source: spellSource(sheet, spell, t),
    tags,
    uses: spellUses(sheet, spell),
    hit: spellHit(sheet, casting, spell, t),
    damage: spellDamage(sheet, spell, level, damageType, t),
    separate: spellSeparate(sheet, casting, spell, level, damageType, t),
    heal: spellHeal(sheet, spell, level, t),
    ritual,
    blocked: !canAct(sheet) || spent,
  };
}

export interface MetamagicOption {
  option: SheetMetamagicContent;
  /** The pool has the points it costs. */
  affordable: boolean;
}

export function metamagicOptions(sheet: SheetData, action: ActionDetail): MetamagicOption[] {
  return (action.metamagics ?? []).map((option) => ({
    option,
    affordable: canPay(sheet, option),
  }));
}

/** A pool with no known maximum pays anything. */
function canPay(sheet: SheetData, option: SheetMetamagicContent): boolean {
  const pool = sheet.resources.find((entry) => entry.ref === option.resource);
  if (pool === undefined) return true;
  const max = resourceMax(sheet, pool);
  if (max === null) return true;
  return max - pool.spent >= option.cost;
}

/** Each pool the options spend, with what is left in it. */
export function metamagicPools(sheet: SheetData, action: ActionDetail): string[] {
  const spent = new Set((action.metamagics ?? []).map((option) => option.resource));
  const texts: string[] = [];
  for (const pool of sheet.resources) {
    if (!spent.has(pool.ref)) continue;
    const max = resourceMax(sheet, pool);
    if (max !== null) texts.push(`${pool.name} ${usesText(max, pool.spent)}`);
  }
  return texts;
}

/** The points and the log row of a Metamagic option. The option never changes
 *  the spell: the points are the only system effect. */
export function spendMetamagic(
  sheet: SheetData,
  option: SheetMetamagicContent,
  t: Translate,
  now: () => number
): SheetData {
  const entry = logMessage(
    { key: 'sheet.log.metamagic', values: { name: option.name, cost: option.cost } },
    'other',
    t,
    now
  );
  let next = sheet;
  if (option.resource !== null) next = adjustResource(next, option.resource, option.cost);
  return { ...next, rollLog: appendLogs(next.rollLog, [entry], now) };
}
