import type { MessageKey } from '../i18n/en';
import { skillLabel } from '../i18n/vocabulary';
import type { AbilityCode, Ref } from '../models/ContentPack';
import type {
  ActionDetail,
  ActionGroup,
  FeatureOwnerKind,
  SheetData,
  SheetDerived,
  SheetEffect,
  SheetFeatureContent,
  SheetSpellContent,
  SkillSummary,
} from '../models/Sheet';
import type { Translate } from '../packs/diagnostics';
import { actionNeedsRow, canBePactWeapon } from './actions';
import { abilityModifier, deathSaveState, durationToRounds } from './combat';
import { effectiveAbilityScore, liveEffects } from './derive';
import { healingItemRefs, itemAffects, orderInventory } from './inventory';
import { resourceMax } from './sheetResources';
import { hasTrait } from './sheetTraits';
import { ABILITY_NAMES, PASSIVE_SPOTLIGHT, shortRef, type RenderText } from './sheetText';

export interface PassiveRow {
  ref: string;
  name: string;
  value: number;
  spotlight: boolean;
}

export interface InventoryRow {
  ref: Ref;
  name: string;
  /** The pack's prose, or what the player typed. Null when neither exists. */
  description: string | null;
  weight: number;
  costCp: number;
  quantity: number;
  equipped: boolean;
  attuned: boolean;
  /** Bound as the pact weapon. */
  pact: boolean;
  /** The character can bind it with Pact of the Blade. */
  pactable: boolean;
  requiresAttunement: boolean;
  isMagicalItem: boolean;
  /** A heal action of its own: first in the list. */
  healing: boolean;
  /** A weapon, armour, an effect or an action of its own. */
  affects: boolean;
}

export interface FeatureGroup {
  kind: FeatureOwnerKind;
  /** Absent when the title already is the kind. */
  kindLabel?: string;
  label: string;
  rows: SheetFeatureContent[];
}

/** One band of the actions card: what keeps a row and what is only mentioned. */
export interface ActionRowGroup {
  group: ActionGroup;
  label: string;
  rows: ActionDetail[];
  mentions: ActionDetail[];
}

/** The action table's chips. `attack` filters on the row's group; `limited`
 *  on a row that spends something; the rest on the activation itself. */
export type ActionFilter =
  | 'all'
  | 'attack'
  | 'action'
  | 'bonus_action'
  | 'reaction'
  | 'other'
  | 'limited';

export interface ActionSection {
  label: MessageKey;
  rows: ActionDetail[];
  mentions: ActionDetail[];
}

export interface SpellRow {
  spell: SheetSpellContent;
  level: number;
  key: string;
}

export interface SpellGroup {
  level: number;
  label: string;
  rows: SpellRow[];
}

export interface SlotRow {
  pool: 'spellcasting' | 'pact';
  level: number;
  max: number;
  spent: number;
}

const OWNER_ORDER: FeatureOwnerKind[] = [
  'class',
  'subclass',
  'species',
  'variant',
  'background',
  'feat',
];

const OWNER_LABELS: Record<FeatureOwnerKind, MessageKey> = {
  class: 'owner.class',
  subclass: 'owner.subclass',
  species: 'owner.species',
  variant: 'owner.variant',
  background: 'owner.background',
  feat: 'owner.feat',
};

/** Pair the two lightest cards (STR and CON) and the two heaviest, so a
 *  two-column phone grid packs without a gap beside Constitution. */
const ABILITY_ORDER: readonly AbilityCode[] = ['STR', 'CON', 'DEX', 'CHA', 'INT', 'WIS'];

const ACTION_GROUP_ORDER: ActionGroup[] = [
  'standard',
  'attack',
  'magic',
  'feature',
  'item',
];

const GROUP_LABELS: Record<ActionGroup, MessageKey> = {
  standard: 'actionGroup.standard',
  attack: 'actionGroup.attack',
  magic: 'actionGroup.magic',
  feature: 'actionGroup.feature',
  item: 'actionGroup.item',
};

export function totalLevel(sheet: SheetData): number {
  return sheet.character.classes.reduce((sum, entry) => sum + entry.level, 0);
}

export function classLine(sheet: SheetData): string | null {
  if (sheet.classes.length === 0) return null;
  return sheet.classes.map((entry) => `${entry.name} ${entry.level}`).join(' / ');
}

/** Bloodied starts at half, the half included: 5 of 10 is bloodied. A
 *  character at 0 is down, not bloodied — the death saves are that state. */
export function hpStatus(sheet: SheetData): 'bloodied' | null {
  const hp = sheet.character.hp;
  if (hp.max <= 0 || hp.current <= 0) return null;
  if (hp.current * 2 <= hp.max) return 'bloodied';
  return null;
}

/** The hit-dice pool is the character level. */
export function maxHitDice(sheet: SheetData): number {
  return totalLevel(sheet);
}

/** Three failures kill and three successes stabilize; the card stops rolling
 *  at either, and only a correction moves the count. */
export function deathState(sheet: SheetData, t: Translate): string {
  const outcome = deathSaveState({
    successes: sheet.combat.deathSaveSuccesses,
    failures: sheet.combat.deathSaveFailures,
  });
  if (outcome === 'dead') return t({ key: 'sheet.death.dead' });
  if (outcome === 'stable') return t({ key: 'sheet.death.stable' });
  return t({ key: 'sheet.death.rolling' });
}

/** One row per carried item: content for the name, weight and price, the
 *  character for how many and whether they are equipped. The order is the
 *  sheet's priority, not the pack's. */
export function inventoryRows(sheet: SheetData): InventoryRow[] {
  const actions = sheet.actions;
  const healing = healingItemRefs(actions);
  const binds = hasTrait(liveEffects(sheet), 'pact_weapon');
  const rows = sheet.character.items.map((carried) => {
    const content = sheet.items.find((entry) => entry.ref === carried.item);
    return {
      ref: carried.item,
      name: content?.name ?? shortRef(carried.item),
      description: content?.description ?? null,
      weight: content?.weight ?? 0,
      costCp: content?.costCp ?? 0,
      quantity: carried.quantity,
      equipped: carried.equipped,
      attuned: carried.attuned,
      pact: carried.pact === true,
      pactable: binds && content?.weapon != null && canBePactWeapon(content.weapon),
      requiresAttunement: content?.requiresAttunement ?? false,
      isMagicalItem: content?.isMagicalItem ?? false,
      healing: healing.has(carried.item),
      affects: content !== undefined && itemAffects(content, actions),
    };
  });
  return orderInventory(rows);
}

export function carriedWeight(rows: readonly InventoryRow[]): number {
  const pounds = rows.reduce((sum, row) => sum + row.weight * row.quantity, 0);
  return Math.round(pounds * 10) / 10;
}

/** Worn armour outside the character's training is a note, not a block. */
/** A character with no spellcasting class, cantrip or spell has no spell list
 *  to open. */
export function canCast(sheet: SheetData, derived: SheetDerived): boolean {
  return sheet.spells.length > 0 || derived.spellcasting.length > 0;
}

export function untrainedArmour(
  sheet: SheetData,
  rows: readonly InventoryRow[],
): InventoryRow[] {
  const trained = new Set(sheet.training.armourTypes);
  return rows.filter((row) => {
    if (!row.equipped) return false;
    const armour = sheet.items.find((entry) => entry.ref === row.ref)?.armour;
    if (armour === null || armour === undefined) return false;
    return !trained.has(armour.type);
  });
}

/** The feature options the character picked, keyed by the feature that
 *  offered them. A `feature_option` pick stores the child's ref. */
function chosenFeatureOptions(sheet: SheetData): Map<string, string[]> {
  const chosen = new Map<string, string[]>();
  for (const pick of sheet.character.featureChoices) {
    if (!('feature' in pick.payload)) continue;
    const children = chosen.get(pick.feature) ?? [];
    children.push(pick.payload.feature);
    chosen.set(pick.feature, children);
  }
  return chosen;
}

/** The chosen option features of a feature, or null when it has none. A
 *  feature whose prose lists every option is explained by the picked one. */
export function chosenOptions(
  sheet: SheetData,
  feature: SheetFeatureContent,
): SheetFeatureContent[] | null {
  const refs = chosenFeatureOptions(sheet).get(feature.ref) ?? [];
  const options = refs
    .map((ref) => sheet.features.find((entry) => entry.ref === ref))
    .filter((entry): entry is SheetFeatureContent => entry !== undefined);
  if (options.length === 0) return null;
  return options;
}

/** The feats have no owner to name, so the kind itself is their title. */
function groupLabels(
  feature: SheetFeatureContent,
  t: Translate,
): Pick<FeatureGroup, 'kindLabel' | 'label'> {
  const kindLabel = t({ key: OWNER_LABELS[feature.ownerKind] });
  if (feature.ownerKind === 'feat') return { label: kindLabel };
  if (feature.ownerName === '') return { kindLabel, label: shortRef(feature.owner) };
  return { kindLabel, label: feature.ownerName };
}

/** One group per owner, in class -> origin order, with the class's own
 *  features first at each level. A chosen option is nested under the feature
 *  that offered it, so it never appears as an unrelated row. */
export function featureGroups(sheet: SheetData, t: Translate): FeatureGroup[] {
  const features = sheet.features;
  const nested = new Set<string>();
  for (const [parent, children] of chosenFeatureOptions(sheet)) {
    if (!features.some((entry) => entry.ref === parent)) continue;
    for (const child of children) nested.add(child);
  }
  const byOwner = new Map<string, FeatureGroup>();
  for (const feature of features) {
    if (nested.has(feature.ref)) continue;
    const key = `${feature.ownerKind}|${feature.owner}`;
    const group = byOwner.get(key);
    if (group === undefined) {
      byOwner.set(key, {
        kind: feature.ownerKind,
        ...groupLabels(feature, t),
        rows: [feature],
      });
      continue;
    }
    group.rows.push(feature);
  }
  return [...byOwner.values()]
    .sort(
      (a, b) =>
        OWNER_ORDER.indexOf(a.kind) - OWNER_ORDER.indexOf(b.kind) ||
        a.label.localeCompare(b.label),
    )
    .map((group) => ({
      kind: group.kind,
      kindLabel: group.kindLabel,
      label: group.label,
      rows: [...group.rows].sort(
        (a, b) => (a.level ?? 0) - (b.level ?? 0) || a.name.localeCompare(b.name),
      ),
    }));
}

/** The owned effect that overrides this action, with the name the row badges
 *  it with. Null when no effect moves it. */
export function actionOverrideFor(
  sheet: SheetData,
  action: ActionDetail,
): { effect: string; activation: SheetEffect['actionOverrides'][number]['activation'] } | null {
  for (const effect of liveEffects(sheet)) {
    for (const override of effect.actionOverrides) {
      if (override.action !== action.key) continue;
      return { effect: effect.name, activation: override.activation };
    }
  }
  return null;
}

/** A passive effect can move a standard action to a better activation; the
 *  row then reads and files itself under the activation the effect names. */
export function activationOf(
  sheet: SheetData,
  action: ActionDetail,
): ActionDetail['activation'] {
  const override = actionOverrideFor(sheet, action);
  if (override !== null) return override.activation;
  return action.activation;
}

/** The pool an action spends, when it spends one. A resource row is the
 *  tracker the player presses; its description is the popup behind the name. */
export function resourceForAction(
  sheet: SheetData,
  action: ActionDetail,
): SheetData['resources'][number] | null {
  const cost = action.costs.find(
    (entry) => entry.kind === 'resource' && entry.resource !== null,
  );
  if (cost === undefined || cost.resource === null) return null;
  return sheet.resources.find((entry) => entry.ref === cost.resource) ?? null;
}

/** The prose behind a pool: its feature's, matched by ref and then by name. */
export function resourceText(
  sheet: SheetData,
  resource: SheetData['resources'][number],
): string | null {
  if (resource.featureRef !== null) {
    const owner = sheet.features.find((feature) => feature.ref === resource.featureRef);
    if (owner !== undefined) return owner.description;
  }
  const named = sheet.features.find((feature) => feature.name === resource.name);
  return named?.description ?? null;
}

/** The words behind a row's name: its own note, its spell, the feature behind
 *  the pool it spends or the feature that grants it. */
export function actionText(
  sheet: SheetData,
  action: ActionDetail,
  render: RenderText
): string | null {
  if (action.note !== null) return render(action.note);
  // A pool row's note step only says "Use"; its words are its feature's.
  const resource = resourceForAction(sheet, action);
  if (resource !== null && action.ref === `resource:${resource.ref}`) {
    return resourceText(sheet, resource);
  }
  const note = action.steps.find((step) => step.kind === 'note');
  if (note !== undefined) return render(note.label);
  if (action.source === 'spell') {
    return sheet.spells.find((spell) => spell.ref === action.owner)?.description ?? null;
  }
  if (resource !== null) return resourceText(sheet, resource);
  if (action.ownerKind !== 'feature') return null;
  return sheet.features.find((feature) => feature.ref === action.owner)?.description ?? null;
}

/** A row that costs no part of the turn belongs under Other. */
export function isTracker(sheet: SheetData, action: ActionDetail): boolean {
  const activation = activationOf(sheet, action);
  return activation === 'free' || activation === 'manual';
}

/** An overridden standard action earns a row even though it only logs: the
 *  player needs the button the effect just granted. */
function needsActionRow(sheet: SheetData, action: ActionDetail): boolean {
  if (actionNeedsRow(action)) return true;
  return actionOverrideFor(sheet, action) !== null;
}

/** Only an attack roll earns a spell a place in the Actions card; a save or
 *  a utility spell is cast from its own row on the Spells tab. */
function spellHasAttack(action: ActionDetail): boolean {
  return action.steps.some((step) => step.kind === 'attack');
}

/** One card per class of action. A row is kept only when it rolls or spends
 *  something; the log-only standard actions become a mention. */
export function actionGroups(sheet: SheetData, t: Translate): ActionRowGroup[] {
  return ACTION_GROUP_ORDER
    .map((group) => {
      const visible = sheet.actions
        .filter((action) => action.group === group)
        .filter(
          (action) => group !== 'magic' || action.source !== 'spell' || spellHasAttack(action),
        );
      return {
        group,
        label: t({ key: GROUP_LABELS[group] }),
        rows: visible.filter((action) => needsActionRow(sheet, action)),
        mentions: visible.filter((action) => !needsActionRow(sheet, action)),
      };
    })
    .filter((entry) => entry.rows.length > 0 || entry.mentions.length > 0);
}

export function visibleActions(
  sheet: SheetData,
  rows: readonly ActionDetail[],
  filter: ActionFilter,
): ActionDetail[] {
  if (filter === 'all') return [...rows];
  if (filter === 'attack') return rows.filter((row) => row.group === 'attack');
  if (filter === 'limited') return rows.filter((row) => row.costs.length > 0);
  if (filter === 'other') return rows.filter((row) => isTracker(sheet, row));
  return rows.filter(
    (row) => !isTracker(sheet, row) && activationOf(sheet, row) === filter,
  );
}

/** The filters narrow the mentions too, so a log-only bonus action follows its
 *  own section instead of floating under every table. */
export function visibleMentions(
  sheet: SheetData,
  mentions: readonly ActionDetail[],
  filter: ActionFilter,
): ActionDetail[] {
  if (filter === 'all') return [...mentions];
  if (filter === 'attack' || filter === 'limited') return [];
  if (filter === 'other') return mentions.filter((row) => isTracker(sheet, row));
  return mentions.filter(
    (row) => !isTracker(sheet, row) && activationOf(sheet, row) === filter,
  );
}

/** One table per activation, in the order a turn spends them: a bonus action
 *  and a reaction sit under the actions, never mixed into them. A log-only action is a mention in the section its
 *  activation names, not a line under the whole table. */
export function actionSections(
  sheet: SheetData,
  groups: readonly ActionRowGroup[],
  filter: ActionFilter,
): ActionSection[] {
  const rows = visibleActions(
    sheet,
    groups.flatMap((group) => group.rows),
    filter,
  );
  const mentions = visibleMentions(
    sheet,
    groups.flatMap((group) => group.mentions),
    filter,
  );
  const section = (label: MessageKey, match: (action: ActionDetail) => boolean) => ({
    label,
    rows: rows.filter(match),
    mentions: mentions.filter(match),
  });
  return [
    section(
      'sheet.actionsSection',
      (row) => !isTracker(sheet, row) && activationOf(sheet, row) === 'action',
    ),
    section(
      'sheet.bonusActionsSection',
      (row) => !isTracker(sheet, row) && activationOf(sheet, row) === 'bonus_action',
    ),
    section(
      'sheet.reactionsSection',
      (row) => !isTracker(sheet, row) && activationOf(sheet, row) === 'reaction',
    ),
    section('sheet.otherActionsSection', (row) => isTracker(sheet, row)),
  ].filter((entry) => entry.rows.length > 0 || entry.mentions.length > 0);
}

/** The derived cast for a spell row, found by the same key `deriveActions`
 *  builds. A pack that authored the cast as an explicit action is found by
 *  its owner instead. */
export function spellActionFor(
  sheet: SheetData,
  spell: SheetSpellContent,
): ActionDetail | null {
  const ref = `spell:${spell.ref}:${spell.classRef ?? 'granted'}`;
  const derived = sheet.actions.find((action) => action.ref === ref);
  if (derived !== undefined) return withCostNow(sheet, derived);
  return (
    sheet.actions.find(
      (action) => action.ownerKind === 'spell' && action.owner === spell.ref,
    ) ?? null
  );
}

/** A spell with a free use costs that use first, then a slot. */
function withCostNow(sheet: SheetData, action: ActionDetail): ActionDetail {
  if (action.slotCost === undefined) return action;
  const resource = resourceForAction(sheet, action);
  if (resource === null) return action;
  if (resource.spent < (resourceMax(sheet, resource) ?? 0)) return action;
  return { ...action, costs: [action.slotCost], slotPool: action.slotCost.pool };
}

export function spellRowKey(spell: SheetSpellContent): string {
  return `${spell.ref}|${spell.classRef ?? 'granted'}|${spell.granted}`;
}

/** The slot levels the character actually has at or above the spell's own
 *  level. Pact Magic has one slot level, not every level down to the base. */
export function slotLevels(sheet: SheetData, action: ActionDetail): number[] {
  if (action.source !== 'spell' || action.slotLevel === undefined) return [];
  if (action.slotLevel === 0) return [];
  const base = action.slotLevel;
  const pool = action.slotPool ?? null;
  if (pool === null) return [];
  const levels = sheet.spellSlotMax
    .filter((slot) => slot.pool === pool && slot.max > 0 && slot.level >= base)
    .map((slot) => slot.level);
  return [...new Set(levels)].sort((left, right) => left - right);
}

/** One row per cast level: every slot level the character has at or above
 *  the spell's own level, or the base level when nothing is spent. */
export function spellRows(sheet: SheetData, spell: SheetSpellContent): SpellRow[] {
  const action = spellActionFor(sheet, spell);
  let slots: number[] = [];
  if (action !== null) slots = slotLevels(sheet, action);
  let levels = [spell.level];
  if (slots.length > 0) levels = slots;
  return levels.map((level) => ({
    spell,
    level,
    key: `${spellRowKey(spell)}|${level}`,
  }));
}

export function spellLevels(sheet: SheetData): number[] {
  const levels = new Set<number>();
  for (const spell of sheet.spells) {
    for (const row of spellRows(sheet, spell)) levels.add(row.level);
  }
  return [...levels].sort((a, b) => a - b);
}

export function spellGroupLabel(level: number, t: Translate): string {
  if (level === 0) return t({ key: 'spells.cantripLabel' });
  return t({ key: 'sheet.spellLevelGroup', values: { level } });
}

/** The Spells tab is one table per cast level; `filter` narrows it to one
 *  level, and null keeps every level. */
export function spellGroupsByLevel(
  sheet: SheetData,
  filter: number | null,
  t: Translate,
): SpellGroup[] {
  const rows = sheet.spells.flatMap((spell) => spellRows(sheet, spell));
  return spellLevels(sheet)
    .filter((level) => filter === null || level === filter)
    .map((level) => ({
      level,
      label: spellGroupLabel(level, t),
      rows: rows.filter((row) => row.level === level),
    }));
}

export function slotRows(sheet: SheetData): SlotRow[] {
  return sheet.spellSlotMax.map((slot) => {
    const spent =
      sheet.spellSlots.find(
        (entry) => entry.pool === slot.pool && entry.slotLevel === slot.level,
      )?.spent ?? 0;
    return { pool: slot.pool, level: slot.level, max: slot.max, spent };
  });
}

/** The rounds a concentration has, and how many are left: the effect keeps
 *  the original duration, the state keeps the countdown. */
export function concentrationRounds(
  sheet: SheetData,
): { total: number; remaining: number } | null {
  const concentration = sheet.concentration;
  if (concentration === null) return null;
  const effect = sheet.activeEffects.find(
    (entry) => entry.concentration && entry.name === concentration.name,
  );
  const total =
    effect === undefined
      ? concentration.remaining
      : durationToRounds({
          kind: effect.durationKind,
          amount: effect.durationAmount ?? 0,
        }) ?? concentration.remaining;
  if (total === null || total === undefined || total <= 0) return null;
  const remaining = concentration.remaining ?? total;
  return { total, remaining: Math.max(0, remaining) };
}

/** 0, 1, 2 for the three passives a table uses most; 3 for the rest. */
function passiveRank(ref: string): number {
  const slug = ref.split('/').pop() ?? '';
  const index = PASSIVE_SPOTLIGHT.indexOf(slug);
  if (index === -1) return PASSIVE_SPOTLIGHT.length;
  return index;
}

/** Every skill has a passive score. The three a table asks for by name lead
 *  the list and carry the accent; the rest follow in one alphabetical run
 *  rather than scattered through the skills. */
export function passiveRows(derived: SheetDerived, t: Translate): PassiveRow[] {
  return [...derived.passives]
    .sort((a, b) => passiveRank(a.ref) - passiveRank(b.ref) || a.name.localeCompare(b.name))
    .map((passive) => ({
      ref: passive.ref,
      name: skillLabel(passive.ref, passive.name, t),
      value: passive.value,
      spotlight: passiveRank(passive.ref) < PASSIVE_SPOTLIGHT.length,
    }));
}

/** A skill as its row reads: the name beside the pack's own, which the roll
 *  keeps, and which rank the proficiency ring stands for. */
function skillRow(skill: SkillSummary, t: Translate) {
  let hint: MessageKey = 'sheet.proficientHint';
  if (skill.expertise) hint = 'sheet.expertiseHint';
  return {
    ...skill,
    label: skillLabel(skill.ref, skill.name, t),
    proficiencyHint: t({ key: hint }),
  };
}

export function abilityGroups(sheet: SheetData, derived: SheetDerived, t: Translate) {
  return [...derived.saves]
    .sort((a, b) => ABILITY_ORDER.indexOf(a.ability) - ABILITY_ORDER.indexOf(b.ability))
    .map((save) => {
      const score = effectiveAbilityScore(sheet.character, save.ability, liveEffects(sheet));
      return {
        ability: save.ability,
        name: t({ key: ABILITY_NAMES[save.ability] }),
        score,
        modifier: abilityModifier(score),
        save: save.modifier,
        proficient: save.proficient,
        skills: derived.skills
          .filter((skill) => skill.ability === save.ability)
          .map((skill) => skillRow(skill, t)),
      };
    });
}
