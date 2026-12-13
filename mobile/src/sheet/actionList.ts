import { canAct } from '../../../shared/characters/sheetHp';
import { attackModifier } from '../../../shared/characters/sheetRolls';
import type { RenderText } from '../../../shared/characters/sheetText';
import {
  actionGroups,
  actionOverrideFor,
  actionSections,
  resourceForAction,
  resourceText,
  type ActionSection,
} from '../../../shared/characters/sheetViews';
import type { AbilityCode } from '../../../shared/models/ContentPack';
import type { ActionDetail, ActionStep, SheetData } from '../../../shared/models/Sheet';
import type { Translate } from '../../../shared/packs/diagnostics';
import { asksFirst, spellCastFor, type SpellCast } from './spellList';

/** What the Actions view lists: every section a turn spends, Action even when
 *  empty. Null at 0 hit points, when there is nothing to do but death saves. */
export function actionList(sheet: SheetData, t: Translate): ActionSection[] | null {
  if (!canAct(sheet)) return null;
  const sections = actionSections(sheet, actionGroups(sheet, t), 'all');
  if (sections.some((section) => section.label === 'sheet.actionsSection')) return sections;
  return [{ label: 'sheet.actionsSection', rows: [], mentions: [] }, ...sections];
}

export interface RowButtons {
  hit: number | null;
  dc: { dc: number; ability: AbilityCode | null } | null;
  damage: ActionStep[];
  use: 'reaction' | 'override' | 'cast' | 'primary' | null;
  /** The spell that has to be asked about before it is rolled. */
  cast: SpellCast | null;
}

export function rowButtons(sheet: SheetData, action: ActionDetail): RowButtons {
  const hit = hitBonus(sheet, action);
  const dc = saveDc(action);
  const damage = action.steps.filter((step) => step.damage.length > 0);
  const rolls = hit !== null || dc !== null || damage.length > 0;
  const cast = askingCast(sheet, action);
  return { hit, dc, damage, use: buttonUse(sheet, action, rolls, cast), cast };
}

function askingCast(sheet: SheetData, action: ActionDetail): SpellCast | null {
  const cast = spellCastFor(sheet, action);
  if (cast === null || !asksFirst(cast)) return null;
  return cast;
}

function hitBonus(sheet: SheetData, action: ActionDetail): number | null {
  const attack = action.steps.find((step) => step.kind === 'attack');
  if (attack === undefined) return null;
  return attackModifier(sheet.character, attack, sheet.effects);
}

function saveDc(action: ActionDetail): RowButtons['dc'] {
  for (const step of action.steps) {
    const saved = step.kind === 'save' || step.kind === 'check';
    if (saved && step.dc !== null) return { dc: step.dc, ability: step.ability };
  }
  return null;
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

/** The words behind a row's name: its own note, its spell, or the feature
 *  behind the pool it spends. */
export function actionText(
  sheet: SheetData,
  action: ActionDetail,
  render: RenderText
): string | null {
  if (action.note !== null) return render(action.note);
  const note = action.steps.find((step) => step.kind === 'note');
  if (note !== undefined) return render(note.label);
  if (action.source === 'spell') {
    return sheet.spells.find((spell) => spell.ref === action.owner)?.description ?? null;
  }
  const resource = resourceForAction(sheet, action);
  if (resource === null) return null;
  return resourceText(sheet, resource);
}
