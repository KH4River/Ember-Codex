import { canAct } from '../../../shared/characters/sheetHp';
import { spellStep, type PlayStep } from '../../../shared/characters/sheetPlay';
import {
  slotLevels,
  slotRows,
  spellActionFor,
  spellGroupsByLevel,
  type SlotRow,
} from '../../../shared/characters/sheetViews';
import type { ActionDetail, SheetData, SheetSpellContent } from '../../../shared/models/Sheet';
import type { Translate } from '../../../shared/packs/diagnostics';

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

/** What the Spells view lists: the pact slots, then one section per level. Null
 *  at 0 hit points, when there is nothing to do but death saves. */
export function spellList(sheet: SheetData, t: Translate): SpellSection[] | null {
  if (!canAct(sheet)) return null;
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

/** The level the cast sheet opens on. */
export function castLevelFor(castLevels: number[], wanted: number): number {
  if (castLevels.includes(wanted)) return wanted;
  return castLevels[0] ?? wanted;
}

/** Whether casting has a question to ask before the dice. */
export function asksFirst(cast: SpellCast): boolean {
  return cast.needsSlot || (cast.spell.damageTypeChoices?.length ?? 0) > 0;
}

/** A spell that attacks rolls only the attack when cast, so its damage is its
 *  own roll, at the level the row is listed at. Null for any other spell. */
export function attackDamage(cast: SpellCast, level: number): PlayStep | null {
  const play = spellStep(cast.action, cast.spell.level, level, null);
  if (play === null || play.step.kind !== 'attack' || play.step.damage.length === 0) return null;
  return play;
}
