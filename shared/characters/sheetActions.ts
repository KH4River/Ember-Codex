import { actionReady } from './sheetHp';
import { damageForStep } from './sheetOutcomes';
import { primaryStep, spellStep, type PlayStep } from './sheetPlay';
import { hitBonus, saveDc, type SaveDc } from './sheetRolls';
import { ACTIVATION_LABELS, join, rangeText, SOURCE_LABELS, type RenderText } from './sheetText';
import {
  actionGroups,
  actionOverrideFor,
  actionSections,
  activationOf,
  slotRows,
  type ActionSection,
} from './sheetViews';
import type { MessageKey } from '../i18n/en';
import type { ActionDetail, ActionStep, SheetData } from '../models/Sheet';
import type { Translate } from '../packs/diagnostics';
import {
  asksFirst,
  castChoice,
  spellCastFor,
  type CastChoice,
  type SpellCast,
} from './sheetSpells';

/** What the Actions view lists: every section a turn spends, Action even when
 *  empty. */
export function actionList(sheet: SheetData, t: Translate): ActionSection[] {
  const sections = actionSections(sheet, actionGroups(sheet, t), 'all');
  if (sections.some((section) => section.label === 'sheet.actionsSection')) return sections;
  return [{ label: 'sheet.actionsSection', rows: [], mentions: [] }, ...sections];
}

export interface RowButtons {
  hit: number | null;
  dc: SaveDc | null;
  damage: ActionStep[];
  use: 'reaction' | 'override' | 'cast' | 'primary' | null;
  /** The spell that has to be asked about before it is rolled. */
  cast: SpellCast | null;
  /** A slot it costs is not there, so it cannot be used. */
  noSlot: boolean;
  /** Its moment has come: nothing works at 0 hit points but what is for it. */
  ready: boolean;
}

export function rowButtons(sheet: SheetData, action: ActionDetail): RowButtons {
  const hit = hitBonus(sheet, action);
  const dc = saveDc(action);
  // Damage beside a saving throw or a check does not use the row: the DC still
  // has to be spent for, and the check is the character's own roll.
  const owed = action.steps.some((step) => step.kind === 'save' || step.kind === 'check');
  // Damage that costs something is the row's one use, so it has no free button.
  const paid = action.source === 'content' && action.costs.length > 0 && hit === null && !owed;
  const damage = action.steps.filter((step) => step.damage.length > 0 && !paid);
  const rolls = hit !== null || (damage.length > 0 && !owed);
  const cast = askingCast(sheet, action);
  const use = buttonUse(sheet, action, rolls, cast);
  return {
    hit,
    dc,
    damage,
    use,
    cast,
    noSlot: !hasSlotFor(sheet, action),
    ready: actionReady(sheet, action),
  };
}

/** False when a feature costs a slot the character has none left of. A spell is
 *  not judged here: the cast question offers the levels that still have one. */
export function hasSlotFor(sheet: SheetData, action: ActionDetail): boolean {
  if (spellCastFor(sheet, action) !== null) return true;
  return action.costs.every((cost) => {
    if (cost.kind !== 'spell_slot') return true;
    return slotRows(sheet).some(
      (slot) =>
        slot.pool === (cost.pool ?? 'spellcasting') &&
        slot.level === (cost.level ?? 1) &&
        slot.spent + cost.amount <= slot.max
    );
  });
}

function askingCast(
  sheet: SheetData,
  action: ActionDetail,
  asks: (cast: SpellCast) => boolean = asksFirst
): SpellCast | null {
  const cast = spellCastFor(sheet, action);
  if (cast === null || !asks(cast)) return null;
  return cast;
}

/** A row that rolls nothing from its other buttons still needs a way in. */
function buttonUse(
  sheet: SheetData,
  action: ActionDetail,
  rolls: boolean,
  cast: SpellCast | null
): RowButtons['use'] {
  if (action.mitigation || action.reroll) return 'reaction';
  if (actionOverrideFor(sheet, action) !== null) return 'override';
  // The to-hit button casts an attack spell; the others need their own.
  if (cast !== null && !action.steps.some((step) => step.kind === 'attack')) return 'cast';
  if (!rolls && action.steps.length > 0) return 'primary';
  return null;
}

/** What a press on a row throws when the view asks nothing first: a spell is
 *  cast from the lowest level with a slot left, anything else rolls its first
 *  step. Null when the row has no step. */
export function actionPlay(
  sheet: SheetData,
  action: ActionDetail,
  damageType: string | null
): PlayStep | null {
  const cast = spellCastFor(sheet, action);
  if (cast === null) return primaryStep(action);
  const { level } = castChoice(cast, cast.spell.level, damageType);
  return spellStep(action, cast.spell.level, level, damageType);
}

export type SubtitlePart =
  | 'range'
  | 'source'
  | 'activation'
  | 'override'
  | 'attacks'
  | 'level'
  | 'moment';

type PartText = (sheet: SheetData, action: ActionDetail, t: Translate) => string | null | undefined;

const SUBTITLE_PARTS: Record<SubtitlePart, PartText> = {
  range: (_sheet, action, t) => rangeText(action, t),
  source: (_sheet, action, t) => t({ key: SOURCE_LABELS[action.source] }),
  activation: (sheet, action, t) => t({ key: ACTIVATION_LABELS[activationOf(sheet, action)] }),
  override: (sheet, action) => actionOverrideFor(sheet, action)?.effect,
  attacks: (_sheet, action, t) => {
    const count = action.attacks ?? 1;
    if (count <= 1) return null;
    return t({ key: 'sheet.attacksPerAction', values: { count } });
  },
  level: (_sheet, action, t) => {
    const level = action.slotLevel ?? 0;
    if (action.source !== 'spell' || level <= 0) return null;
    return t({ key: 'sheet.level', values: { level } });
  },
  moment: (sheet, action, t) => {
    if (action.whenDown) return t({ key: 'sheet.moment.down' });
    const window = sheet.effects.find((effect) => effect.ref === action.whileActive);
    if (window === undefined) return null;
    return t({ key: 'sheet.moment.while', values: { effect: window.name } });
  },
};

/** The line under a row's name, with the parts the view has room for. */
export function actionSubtitle(
  sheet: SheetData,
  action: ActionDetail,
  t: Translate,
  parts: readonly SubtitlePart[]
): string {
  return join(...parts.map((part) => SUBTITLE_PARTS[part](sheet, action, t)));
}

export function reactionLabel(action: ActionDetail): MessageKey {
  if (action.mitigation?.operation === 'half') return 'sheet.reaction.half';
  if (action.mitigation) return 'sheet.reaction.reduce';
  return 'sheet.reaction.reroll';
}

/** A damage roll carried by the attack itself has only "Attack" for a name. */
export function damageChoiceLabel(
  sheet: SheetData,
  action: ActionDetail,
  step: ActionStep,
  index: number,
  render: RenderText
): string {
  const damage = damageForStep(sheet, action, step);
  if (index === 0 && step.kind === 'attack') return damage;
  return join(render(step.label), damage);
}

export type RowPress = { ask: CastChoice } | { play: PlayStep };

/** What a press on a row does: a spell the view has a question for is asked
 *  about, anything else is thrown. Null when the row has no step. */
export function rowPress(
  sheet: SheetData,
  action: ActionDetail,
  damageType: string | null,
  asks: (cast: SpellCast) => boolean = asksFirst
): RowPress | null {
  const cast = askingCast(sheet, action, asks);
  if (cast !== null) return { ask: castChoice(cast, cast.spell.level, damageType) };
  const play = actionPlay(sheet, action, damageType);
  if (play === null) return null;
  return { play };
}
