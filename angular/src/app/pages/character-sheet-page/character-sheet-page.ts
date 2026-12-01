import { Component, OnDestroy, OnInit, computed, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { skip } from 'rxjs';

import { CharactersService } from '@/characters/characters.service';
import { proseSections, type ProseSection } from '@/characters/prose';
import { actionNeedsRow, spellCastAt } from '@/characters/actions';
import {
  abilityModifier,
  concentrationSaveDc,
  durationToRounds,
  nextRound,
  nextTurn,
  recordDeathSave,
  resetDeathSaves,
  resolveDeathSave,
  rollD20,
  rollDice,
  resourceTotal,
  tickConditions,
  tickEffects,
  type DeathSaveCounts,
} from '@/characters/combat';
import {
  criticalThreshold,
  deriveSheet,
  effectRollBonus,
  effectiveAbilityScore,
} from '@/characters/derive';
import { healingItemRefs, itemAffects, orderInventory } from '@/characters/inventory';
import type {
  ActionDetail,
  ActionGroup,
  ActionStep,
  ActiveEffect,
  CombatState,
  EffectRollScope,
  FeatureOwnerKind,
  ResourceRecoveryEvent,
  SheetData,
  SheetEffect,
  SheetEffectRollModifier,
  SheetFeatureContent,
  SheetSpellContent,
  SkillSummary,
} from '@/models/Sheet';
import type { CharacterItem, CharacterRollLogEntry } from '@/models/Character';
import type { AbilityCode, ArmourType, Ref, WeaponCategory } from '@/models/ContentPack';

/** The local sheet. It rolls what the content declares and tracks the state a
 *  player would otherwise keep on paper; it never decides whether an attack
 *  hits or whether a reaction is legal. */
interface InventoryRow {
  ref: Ref;
  name: string;
  weight: number;
  costCp: number;
  quantity: number;
  equipped: boolean;
  attuned: boolean;
  requiresAttunement: boolean;
  isMagicalItem: boolean;
  /** A heal action of its own: first in the list. */
  healing: boolean;
  /** A weapon, armour, an effect or an action of its own. */
  affects: boolean;
}

interface FeatureGroup {
  kind: FeatureOwnerKind;
  kindLabel: string;
  label: string;
  rows: SheetFeatureContent[];
}

/** One band of the actions card: what keeps a row and what is only mentioned. */
interface ActionRowGroup {
  group: ActionGroup;
  label: string;
  rows: ActionDetail[];
  mentions: ActionDetail[];
}

interface AbilitySection {
  label: string;
  rows: AbilityRow[];
}

interface AbilityRow {
  ability: AbilityCode;
  name: string;
  score: number;
  modifier: number;
  save: number;
  proficient: boolean;
  skills: SkillSummary[];
}

interface RollDie {
  sides: number;
  value: number;
}

/** What the roll banner shows: the dice as rolled and the number they add
 *  up to. The animation only changes the faces on screen. */
interface RollDisplay {
  label: string;
  dice: RollDie[];
  total: number;
}

const OWNER_ORDER: FeatureOwnerKind[] = [
  'class',
  'subclass',
  'species',
  'variant',
  'background',
];

const OWNER_LABELS: Record<FeatureOwnerKind, string> = {
  class: 'Class',
  subclass: 'Subclass',
  species: 'Species',
  variant: 'Variant',
  background: 'Background',
};

const ACTION_GROUP_ORDER: ActionGroup[] = [
  'standard',
  'attack',
  'magic',
  'feature',
  'item',
];

const GROUP_LABELS: Record<ActionGroup, string> = {
  standard: 'Standard actions',
  attack: 'Attack',
  magic: 'Magic',
  feature: 'Feature actions',
  item: 'Item actions',
};

/** The sheet is one page with one section on screen; the URL names the
 *  section so a reload or the Edit link lands on the same one. */
export type SheetView = 'overview' | 'combat' | 'actions' | 'spells' | 'inventory' | 'features';

interface ViewTab {
  view: SheetView;
  label: string;
}

const VIEW_TABS: ViewTab[] = [
  { view: 'overview', label: 'Overview' },
  { view: 'combat', label: 'Combat' },
  { view: 'actions', label: 'Actions' },
  { view: 'spells', label: 'Spells' },
  { view: 'inventory', label: 'Inventory' },
  { view: 'features', label: 'Features' },
];

const DEFAULT_VIEW: SheetView = 'overview';

function viewOf(value: string | null): SheetView {
  const match = VIEW_TABS.find((tab) => tab.view === value);
  if (match === undefined) return DEFAULT_VIEW;
  return match.view;
}

@Component({
  selector: 'app-character-sheet-page',
  imports: [MatButtonModule, RouterLink],
  templateUrl: './character-sheet-page.html',
  styleUrl: './character-sheet-page.scss',
})
export class CharacterSheetPage implements OnInit, OnDestroy {
  private readonly characters = inject(CharactersService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private rollTimer: ReturnType<typeof setInterval> | null = null;

  readonly uuid = input.required<string>();
  readonly sheet = signal<SheetData | null>(null);
  readonly problems = signal<string[]>([]);
  readonly notice = signal<string | null>(null);
  readonly damageAmount = signal(0);
  readonly deathSavePips = [1, 2, 3];
  readonly views = VIEW_TABS;
  readonly activeView = signal<SheetView>(
    viewOf(this.route.snapshot.queryParamMap.get('view')),
  );
  /** One feature's rules text is open at a time, like a spell row. */
  readonly expandedFeature = signal<string | null>(null);
  /** One chosen slot level per spell action ref; absent means the base level. */
  readonly castLevels = signal<Record<string, number>>({});
  /** An action whose effect would replace a live concentration waits here for
   *  the player's answer instead of replacing it silently. */
  readonly pendingReplace = signal<{ action: ActionDetail; step: ActionStep } | null>(null);
  /** One spell's rules text is open at a time; the card is a reference, not a
   *  wall of prose. */
  readonly expandedSpell = signal<string | null>(null);
  /** The last roll, shown above every view so a cast on the Spells tab is as
   *  visible as an attack on the Combat tab. */
  readonly rollDisplay = signal<RollDisplay | null>(null);
  /** The faces currently on screen; the animation changes only these. */
  readonly shownDice = signal<RollDie[]>([]);
  readonly rolling = signal(false);
  /** One action's explanation is open at a time. */
  readonly expandedAction = signal<string | null>(null);

  readonly character = computed(() => this.sheet()?.character ?? null);

  readonly totalLevel = computed(() =>
    (this.character()?.classes ?? []).reduce((sum, entry) => sum + entry.level, 0),
  );

  readonly classLine = computed(() => {
    const classes = this.sheet()?.classes ?? [];
    if (classes.length === 0) return null;
    return classes.map((entry) => `${entry.name} ${entry.level}`).join(' / ');
  });

  readonly hpPercent = computed(() => {
    const hp = this.character()?.hp;
    if (hp === undefined || hp.max <= 0) return 0;
    return Math.max(0, Math.min(100, Math.round((hp.current / hp.max) * 100)));
  });

  /** At 0 hit points the card becomes the death-save card. The tracker never
   *  hides the heal control: a nat 20 or an ally's spell ends the state. */
  readonly isDown = computed(() => (this.character()?.hp.current ?? 1) === 0);

  readonly deathState = computed(() => {
    const combat = this.sheet()?.combat;
    if (combat === undefined) return 'Rolling';
    if (combat.deathSaveFailures >= 3) return 'Dead';
    if (combat.deathSaveSuccesses >= 3) return 'Stable';
    return 'Rolling';
  });

  readonly acOverridden = computed(
    () => this.character()?.rules.armourClassOverride !== null
      && this.character()?.rules.armourClassOverride !== undefined,
  );

  readonly speedOverridden = computed(
    () => this.character()?.rules.speedOverride !== null
      && this.character()?.rules.speedOverride !== undefined,
  );

  readonly recentLog = computed(() => [...(this.sheet()?.rollLog ?? [])].reverse());

  /** One row per carried item: content for the name, weight and price, the
   *  character for how many and whether they are equipped. The order is the
   *  sheet's priority, not the pack's. */
  readonly inventoryRows = computed<InventoryRow[]>(() => {
    const sheet = this.sheet();
    if (sheet === null) return [];
    const actions = sheet.actions;
    const healing = healingItemRefs(actions);
    const rows = sheet.character.items.map((carried) => {
      const content = sheet.items.find((entry) => entry.ref === carried.item);
      return {
        ref: carried.item,
        name: content?.name ?? shortRef(carried.item),
        weight: content?.weight ?? 0,
        costCp: content?.costCp ?? 0,
        quantity: carried.quantity,
        equipped: carried.equipped,
        attuned: carried.attuned,
        requiresAttunement: content?.requiresAttunement ?? false,
        isMagicalItem: content?.isMagicalItem ?? false,
        healing: healing.has(carried.item),
        affects: content !== undefined && itemAffects(content, actions),
      };
    });
    return orderInventory(rows);
  });

  readonly carriedWeight = computed(() => {
    const pounds = this.inventoryRows().reduce(
      (sum, row) => sum + row.weight * row.quantity,
      0,
    );
    return Math.round(pounds * 10) / 10;
  });

  readonly trainingRows = computed(() => {
    const training = this.sheet()?.training;
    if (training === undefined) return [];
    return [
      {
        label: 'Armour',
        values: training.armourTypes.map((type) => ARMOUR_LABELS[type]),
      },
      {
        label: 'Weapons',
        values: training.weaponCategories.map((code) => WEAPON_LABELS[code]),
      },
      { label: 'Tools', values: training.tools },
      { label: 'Languages', values: training.languages },
    ].filter((row) => row.values.length > 0);
  });

  /** Worn armour outside the character's training is a note, not a block. */
  readonly untrainedArmour = computed<InventoryRow[]>(() => {
    const sheet = this.sheet();
    if (sheet === null) return [];
    const trained = new Set(sheet.training.armourTypes);
    return this.inventoryRows().filter((row) => {
      if (!row.equipped) return false;
      const armour = sheet.items.find((entry) => entry.ref === row.ref)?.armour;
      if (armour === null || armour === undefined) return false;
      return !trained.has(armour.type);
    });
  });

  readonly identityRows = computed(() => {
    const identity = this.sheet()?.character.identity;
    if (identity === undefined) return [];
    return [
      { label: 'Alignment', value: identity.alignment },
      { label: 'Appearance', value: identity.appearance },
      { label: 'Personality', value: identity.personalityTraits },
      { label: 'Ideals', value: identity.ideals },
      { label: 'Bonds', value: identity.bonds },
      { label: 'Flaws', value: identity.flaws },
      { label: 'Backstory', value: identity.backstory },
    ].filter((row) => (row.value ?? '').trim() !== '');
  });

  readonly experienceText = computed(() => {
    const xp = this.character()?.experiencePoints;
    if (xp === null || xp === undefined) return 'Milestone levelling';
    return `${xp} XP`;
  });

  /** One group per owner, in class -> origin order, with the class's own
   *  features first at each level. */
  readonly featureGroups = computed<FeatureGroup[]>(() => {
    const features = this.sheet()?.features ?? [];
    const byOwner = new Map<string, FeatureGroup>();
    for (const feature of features) {
      const key = `${feature.ownerKind}|${feature.owner}`;
      const group = byOwner.get(key);
      if (group === undefined) {
        byOwner.set(key, {
          kind: feature.ownerKind,
          kindLabel: OWNER_LABELS[feature.ownerKind],
          label: feature.ownerName === '' ? shortRef(feature.owner) : feature.ownerName,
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
  });

  /** One card per class of action. A row is kept only when it rolls or spends
   *  something; the log-only standard actions become a mention. The Combat tab
   *  carries the attacks alone, because that is what a turn opens with. */
  readonly actionGroups = computed<ActionRowGroup[]>(() => {
    const actions = this.sheet()?.actions ?? [];
    const onlyAttacks = this.activeView() === 'combat';
    return ACTION_GROUP_ORDER.filter((group) => !onlyAttacks || group === 'attack')
      .map((group) => {
        const visible = actions
          .filter((action) => action.group === group)
          .filter(
            (action) =>
              group !== 'magic' || action.source !== 'spell' || this.spellHasAttack(action),
          );
        return {
          group,
          label: GROUP_LABELS[group],
          rows: visible.filter((action) => actionNeedsRow(action)),
          mentions: visible.filter((action) => !actionNeedsRow(action)),
        };
      })
      .filter((entry) => entry.rows.length > 0 || entry.mentions.length > 0);
  });

  readonly rowCount = computed(() =>
    this.actionGroups().reduce((sum, group) => sum + group.rows.length, 0),
  );

  readonly abilitySections = computed<AbilitySection[]>(() => {
    const rows = this.abilityGroups();
    return [
      { label: 'Physical', rows: rows.slice(0, 3) },
      { label: 'Mental', rows: rows.slice(3) },
    ].filter((section) => section.rows.length > 0);
  });

  /** The plan groups a prepared spell once, so a book spell that is prepared
   *  does not also appear under the book. */
  readonly spellGroups = computed(() => {
    const spells = this.sheet()?.spells ?? [];
    const groups = [
      { label: 'Prepared', rows: spells.filter((spell) => spell.prepared) },
      {
        label: 'Cantrips',
        rows: spells.filter((spell) => spell.level === 0 && !spell.granted),
      },
      {
        label: 'Spellbook',
        rows: spells.filter((spell) => spell.inSpellbook && !spell.prepared),
      },
      { label: 'Granted', rows: spells.filter((spell) => spell.granted) },
    ];
    return groups.filter((group) => group.rows.length > 0);
  });

  readonly derived = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return null;
    return deriveSheet(sheet);
  });

  readonly passivePerception = computed(
    () =>
      this.derived()?.passives.find(
        (passive) => passive.name.toLowerCase() === 'perception',
      ) ?? null,
  );

  readonly abilityGroups = computed(() => {
    const character = this.character();
    const computed = this.derived();
    if (character === null || computed === null) return [];
    return computed.saves.map((save) => {
      const score = this.abilityScore(save.ability);
      return {
        ability: save.ability,
        name: ABILITY_NAMES[save.ability],
        score,
        modifier: abilityModifier(score),
        save: save.modifier,
        proficient: save.proficient,
        skills: computed.skills.filter((skill) => skill.ability === save.ability),
      };
    });
  });

  signed(value: number): string {
    if (value > 0) return `+${value}`;
    return `${value}`;
  }

  refName(ref: string): string {
    return shortRef(ref);
  }

  // ---- views ----

  /** The signal, not the DOM, holds the choice, so every roll and spend keeps
   *  working after the cards are rebuilt for another view. */
  selectView(view: SheetView): void {
    if (this.activeView() === view) return;
    this.activeView.set(view);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { view },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }

  roundsText(rounds: number): string {
    if (rounds === 1) return '1 round';
    return `${rounds} rounds`;
  }

  recoveryText(resource: SheetData['resources'][number]): string {
    if (resource.recovery.length === 0) return 'Manual reset';
    return resource.recovery
      .map((recovery) => {
        const label = RECOVERY_LABELS[recovery.event];
        if (recovery.amount === undefined) return `${label}: all`;
        return `${label}: ${recovery.amount}`;
      })
      .join(' · ');
  }

  isManualMax(resource: SheetData['resources'][number]): boolean {
    return (
      resource.maxOverride === null &&
      resource.terms.some((term) => term.kind === 'manual')
    );
  }

  isOverMax(resource: SheetData['resources'][number]): boolean {
    const max = this.resourceMax(resource);
    if (max === null) return false;
    return resource.spent > max;
  }

  effectTiming(effect: ActiveEffect): string {
    if (effect.remaining === null) return DURATION_LABELS[effect.durationKind];
    return `${this.roundsText(effect.remaining)} · ends at ${EXPIRY_LABELS[effect.expiresOn]}`;
  }

  conditionTiming(condition: SheetData['conditions'][number]): string {
    if (condition.remainingRounds === null) return 'No duration';
    return `${this.roundsText(condition.remainingRounds)} left`;
  }

  activationLabel(action: ActionDetail): string {
    return ACTIVATION_LABELS[action.activation];
  }

  /** Only an attack roll earns a spell a place in the Actions card; a save or
   *  a utility spell is cast from its own row on the Spells tab. */
  private spellHasAttack(action: ActionDetail): boolean {
    return action.steps.some((step) => step.kind === 'attack');
  }

  /** The derived cast for a spell row, found by the same key `deriveActions`
   *  builds. A pack that authored the cast as an explicit action is found by
   *  its owner instead. */
  spellActionFor(spell: SheetSpellContent): ActionDetail | null {
    const actions = this.sheet()?.actions ?? [];
    const ref = `spell:${spell.ref}:${spell.classRef ?? 'granted'}`;
    const derived = actions.find((action) => action.ref === ref);
    if (derived !== undefined) return derived;
    return (
      actions.find(
        (action) => action.ownerKind === 'spell' && action.owner === spell.ref,
      ) ?? null
    );
  }

  mentionText(actions: readonly ActionDetail[]): string {
    return actions.map((action) => action.name).join(', ');
  }

  toggleAction(action: ActionDetail): void {
    if (this.expandedAction() === action.ref) {
      this.expandedAction.set(null);
      return;
    }
    this.expandedAction.set(action.ref);
  }

  isActionExpanded(action: ActionDetail): boolean {
    return this.expandedAction() === action.ref;
  }

  /** A utility spell has one note step; its button is the Cast itself. */
  castLabel(step: ActionStep): string {
    if (step.kind === 'note') return 'Cast';
    return this.stepLabel(step);
  }

  spellMeta(spell: SheetSpellContent): string {
    return join(
      titleCase(spell.school),
      spell.castingTime,
      spell.range,
      spell.duration,
    );
  }

  spellSections(spell: SheetSpellContent): ProseSection[] {
    return proseSections(spell.description);
  }

  featureSections(feature: SheetFeatureContent): ProseSection[] {
    return proseSections(feature.description);
  }

  toggleFeature(feature: SheetFeatureContent): void {
    if (this.expandedFeature() === feature.ref) {
      this.expandedFeature.set(null);
      return;
    }
    this.expandedFeature.set(feature.ref);
  }

  isFeatureExpanded(feature: SheetFeatureContent): boolean {
    return this.expandedFeature() === feature.ref;
  }

  spellLevel(spell: SheetSpellContent): string {
    if (spell.level === 0) return 'Cantrip';
    return String(spell.level);
  }

  toggleSpellRow(spell: SheetSpellContent): void {
    const key = this.spellRowKey(spell);
    if (this.expandedSpell() === key) {
      this.expandedSpell.set(null);
      return;
    }
    this.expandedSpell.set(key);
  }

  isSpellExpanded(spell: SheetSpellContent): boolean {
    return this.expandedSpell() === this.spellRowKey(spell);
  }

  spellSource(spell: SheetSpellContent): string {
    if (spell.granted) return 'Granted';
    const className = this.sheet()?.classes.find(
      (entry) => entry.ref === spell.classRef,
    )?.name;
    if (className === undefined) return 'No class';
    return className;
  }

  spellRowKey(spell: SheetSpellContent): string {
    return `${spell.ref}|${spell.classRef ?? 'granted'}|${spell.granted}`;
  }

  /** The slot levels a leveled spell offers, from its base level to the highest
   *  the character has in that spell's pool. A cantrip has none. */
  slotLevels(action: ActionDetail): number[] {
    const sheet = this.sheet();
    if (sheet === null) return [];
    if (action.source !== 'spell' || action.slotLevel === undefined) return [];
    if (action.slotLevel === 0) return [];
    const pool = action.slotPool ?? null;
    if (pool === null) return [];
    let highest = action.slotLevel;
    for (const slot of sheet.spellSlotMax) {
      if (slot.pool !== pool || slot.max <= 0) continue;
      highest = Math.max(highest, slot.level);
    }
    const levels: number[] = [];
    for (let level = action.slotLevel; level <= highest; level += 1) levels.push(level);
    return levels;
  }

  castLevel(action: ActionDetail): number | null {
    if (action.source !== 'spell' || action.slotLevel === undefined) return null;
    const chosen = this.castLevels()[action.ref];
    if (chosen !== undefined) return chosen;
    return action.slotLevel;
  }

  setCastLevel(action: ActionDetail, value: string): void {
    const level = Number(value);
    if (!Number.isInteger(level) || level < 0) return;
    this.castLevels.update((levels) => ({ ...levels, [action.ref]: level }));
  }

  /** A short sentence a player can read at the table. */
  effectSummary(effect: SheetEffect): string {
    const parts: string[] = [];
    if (effect.speedDelta !== 0) parts.push(`${this.signed(effect.speedDelta)} ft speed`);
    if (effect.darkvision !== null) parts.push(`Darkvision ${effect.darkvision} ft`);
    for (const modifier of effect.abilityModifiers) {
      if (modifier.amount === 0) continue;
      parts.push(`${modifier.ability} modifier ${this.signed(modifier.amount)}`);
    }
    for (const roll of effect.rollModifiers) {
      parts.push(rollText(roll));
    }
    if (effect.critThreshold !== null) {
      parts.push(`Critical on ${effect.critThreshold}-20`);
    }
    if (effect.weaponProperties.length > 0) {
      parts.push(`Weapon properties: ${effect.weaponProperties.join(', ')}`);
    }
    for (const modifier of effect.conditionModifiers) {
      parts.push(`${modifier.relation} to ${shortRef(modifier.condition)}`);
    }
    if (effect.recharge !== null) {
      parts.push(`${effect.recharge.max} uses per ${effect.recharge.interval.replace('_', ' ')}`);
    }
    if (parts.length === 0) return 'No numeric effect.';
    return parts.join(' · ');
  }

  goldText(cp: number): string {
    const gp = Math.floor(cp / 100);
    const sp = Math.floor((cp % 100) / 10);
    const copper = cp % 10;
    const parts: string[] = [];
    if (gp > 0) parts.push(`${gp} gp`);
    if (sp > 0) parts.push(`${sp} sp`);
    if (copper > 0) parts.push(`${copper} cp`);
    if (parts.length === 0) return '0 gp';
    return parts.join(' ');
  }

  // ---- inventory ----

  toggleEquipped(row: InventoryRow): void {
    this.updateCarried(row.ref, { equipped: !row.equipped });
  }

  toggleAttuned(row: InventoryRow): void {
    this.updateCarried(row.ref, { attuned: !row.attuned });
  }

  setQuantity(row: InventoryRow, value: string): void {
    const quantity = optionalNumber(value);
    if (quantity === null || quantity < 1) return;
    this.updateCarried(row.ref, { quantity });
  }

  /** Equipping is sheet state: the same rows feed the AC derivation and the
   *  ammunition count. */
  private updateCarried(ref: Ref, change: Partial<CharacterItem>): void {
    this.update((sheet) => ({
      ...sheet,
      character: {
        ...sheet.character,
        items: sheet.character.items.map((carried) =>
          carried.item === ref ? { ...carried, ...change } : carried,
        ),
      },
    }));
  }

  stepLabel(step: ActionStep): string {
    if (step.kind === 'spend') return this.resourceStepLabel('Spend', step);
    if (step.kind === 'regain') return this.resourceStepLabel('Regain', step);
    return STEP_LABELS[step.kind](step);
  }

  slotLabel(slot: { pool: 'spellcasting' | 'pact'; level: number }): string {
    if (slot.pool === 'pact') return 'pact magic';
    return `level ${slot.level}`;
  }

  logTime(entry: CharacterRollLogEntry): string {
    const date = new Date(entry.createdAt);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  private resourceStepLabel(verb: 'Spend' | 'Regain', step: ActionStep): string {
    const name = this.resourceName(step.resource);
    let amount = '';
    if (step.amount !== null) amount = `${step.amount} `;
    if (name === null) return `${verb} ${amount}`.trim();
    return `${verb} ${amount}${name}`;
  }

  private resourceName(ref: string | null): string | null {
    if (ref === null) return null;
    const resource = this.sheet()?.resources.find((entry) => entry.ref === ref);
    if (resource !== undefined) return resource.name;
    return shortRef(ref);
  }

  constructor() {}

  ngOnInit(): void {
    // The field initialiser already read the first value; only later
    // navigations (back, forward, a link) need to move the signal.
    this.route.queryParamMap.pipe(skip(1)).subscribe((params) => {
      this.activeView.set(viewOf(params.get('view')));
    });
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      const sheet = await this.characters.loadSheet(this.uuid());
      if (sheet === null) {
        this.problems.set([`no character with uuid "${this.uuid()}" is stored`]);
        return;
      }
      this.sheet.set(sheet);
    } catch (error) {
      this.problems.set([messageOf(error)]);
    }
  }

  // ---- uses and slots ----

  readonly slotRows = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return [];
    return sheet.spellSlotMax.map((slot) => {
      const spent =
        sheet.spellSlots.find(
          (entry) => entry.pool === slot.pool && entry.slotLevel === slot.level,
        )?.spent ?? 0;
      return { pool: slot.pool, level: slot.level, max: slot.max, spent };
    });
  });

  useMax(use: SheetData['uses'][number]): number {
    const detail = this.sheet()?.useDetails.find((entry) => entry.ref === use.effect);
    return detail?.max ?? 0;
  }

  useName(use: SheetData['uses'][number]): string {
    const detail = this.sheet()?.useDetails.find((entry) => entry.ref === use.effect);
    return detail?.name ?? use.effect;
  }

  spendUse(use: SheetData['uses'][number], amount: number): void {
    this.update((sheet) => {
      const rows = sheet.uses.map((entry) =>
        entry.effect === use.effect
          ? { ...entry, usesSpent: Math.max(0, entry.usesSpent + amount) }
          : entry,
      );
      return { ...sheet, uses: rows };
    });
  }

  spendSlot(row: { pool: 'spellcasting' | 'pact'; level: number }, amount: number): void {
    this.update((sheet) => {
      const rows = sheet.spellSlots.map((entry) => entry);
      const existing = rows.find(
        (entry) => entry.pool === row.pool && entry.slotLevel === row.level,
      );
      if (existing === undefined) {
        rows.push({
          pool: row.pool,
          slotLevel: row.level,
          spent: Math.max(0, amount),
          shortRestGeneration: 0,
          longRestGeneration: 0,
        });
        return { ...sheet, spellSlots: rows };
      }
      return {
        ...sheet,
        spellSlots: rows.map((entry) =>
          entry.pool === row.pool && entry.slotLevel === row.level
            ? { ...entry, spent: Math.max(0, entry.spent + amount) }
            : entry,
        ),
      };
    });
  }

  // ---- resources ----
  resourceMax(resource: SheetData['resources'][number]): number | null {
    if (resource.maxOverride !== null) return resource.maxOverride;
    const character = this.character();
    if (character === null) return null;
    const characterLevel = character.classes.reduce(
      (sum, entry) => sum + entry.level,
      0,
    );
    return resourceTotal(resource, {
      characterLevel,
      classLevel: (classRef) =>
        character.classes.find((entry) => entry.class === classRef)?.level ?? 0,
      abilityModifier: (ability) =>
        abilityModifier(effectiveAbilityScore(character, ability, this.sheet()?.effects ?? [])),
      proficiencyBonus: 2 + Math.floor((characterLevel - 1) / 4),
    });
  }

  resourceRemaining(resource: SheetData['resources'][number]): string {
    const max = this.resourceMax(resource);
    if (max === null) return `${resource.spent} spent`;
    return `${max - resource.spent}/${max}`;
  }

  spend(resource: SheetData['resources'][number], amount: number): void {
    this.update((sheet) => ({
      ...sheet,
      resources: sheet.resources.map((entry) =>
        entry.ref === resource.ref
          ? { ...entry, spent: Math.max(0, entry.spent + amount) }
          : entry,
      ),
    }));
  }

  regain(resource: SheetData['resources'][number], amount: number): void {
    this.spend(resource, -amount);
  }

  setResourceMax(resource: SheetData['resources'][number], value: string): void {
    const maxOverride = optionalNumber(value);
    this.update((sheet) => ({
      ...sheet,
      resources: sheet.resources.map((entry) =>
        entry.ref === resource.ref ? { ...entry, maxOverride } : entry,
      ),
    }));
  }

  // ---- turn and rest ----

  endTurn(): void {
    this.update((sheet) => {
      const ticked = tickEffects(sheet.activeEffects, 'turn_end');
      const expiredConditions = tickConditions(sheet.conditions);
      const endedConcentration = this.endsConcentration(ticked.expired, sheet);
      return {
        ...sheet,
        activeEffects: ticked.remaining,
        concentration: endedConcentration ? null : sheet.concentration,
        conditions: expiredConditions.remaining,
        combat: nextTurn(sheet.combat),
        rollLog: this.appendLogs(sheet.rollLog, [
          ...ticked.expired.map((effect) => logEntry(`Ended: ${effect.name}`, 'other')),
          ...expiredConditions.expired.map((condition) =>
            logEntry(`Ended: ${shortRef(condition.condition)}`, 'other'),
          ),
        ]),
      };
    });
  }

  startTurn(): void {
    this.update((sheet) => {
      const ticked = tickEffects(sheet.activeEffects, 'turn_start');
      const endedConcentration = this.endsConcentration(ticked.expired, sheet);
      return {
        ...sheet,
        activeEffects: ticked.remaining,
        concentration: endedConcentration ? null : sheet.concentration,
        rollLog: this.appendLogs(
          sheet.rollLog,
          ticked.expired.map((effect) => logEntry(`Ended: ${effect.name}`, 'other')),
        ),
      };
    });
  }

  newRound(): void {
    this.update((sheet) => ({ ...sheet, combat: nextRound(sheet.combat) }));
  }

  private endsConcentration(
    expired: { concentration: boolean; name: string }[],
    sheet: SheetData,
  ): boolean {
    if (sheet.concentration === null) return false;
    return expired.some(
      (effect) => effect.concentration && effect.name === sheet.concentration?.name,
    );
  }

  shortRest(): void {
    this.update((sheet) => ({
      ...sheet,
      character: {
        ...sheet.character,
        rests: {
          ...sheet.character.rests,
          short: sheet.character.rests.short + 1,
        },
      },
      resources: sheet.resources.map((resource) => ({
        ...resource,
        spent: recovered(resource, 'short_rest'),
        shortRestGeneration: resource.shortRestGeneration + 1,
      })),
      uses: sheet.uses.map((use) => ({
        ...use,
        shortRestGeneration: use.shortRestGeneration + 1,
      })),
      spellSlots: sheet.spellSlots.map((slot) =>
        slot.pool === 'pact'
          ? { ...slot, spent: 0, shortRestGeneration: slot.shortRestGeneration + 1 }
          : slot,
      ),
    }));
  }

  longRest(): void {
    this.update((sheet) => ({
      ...sheet,
      character: {
        ...sheet.character,
        rests: {
          ...sheet.character.rests,
          long: sheet.character.rests.long + 1,
        },
        hp: {
          ...sheet.character.hp,
          current: sheet.character.hp.max,
          temp: 0,
        },
      },
      resources: sheet.resources.map((resource) => ({
        ...resource,
        spent: recovered(resource, 'long_rest'),
        longRestGeneration: resource.longRestGeneration + 1,
      })),
      uses: sheet.uses.map((use) => ({
        ...use,
        usesSpent: 0,
        longRestGeneration: use.longRestGeneration + 1,
      })),
      spellSlots: sheet.spellSlots.map((slot) => ({
        ...slot,
        spent: 0,
        longRestGeneration: slot.longRestGeneration + 1,
      })),
      concentration: null,
      combat: this.withDeathSaves(sheet.combat, resetDeathSaves()),
      activeEffects: withoutConcentration(
        sheet.activeEffects.filter(
          (effect) =>
            effect.durationKind !== 'until_rest' && effect.durationKind !== 'rounds',
        ),
        sheet.concentration,
      ),
      rollLog: this.appendLogs(sheet.rollLog, [logEntry('Long rest', 'other')]),
    }));
  }

  // ---- concentration ----

  endConcentration(): void {
    this.update((sheet) => ({
      ...sheet,
      concentration: null,
      activeEffects: withoutConcentration(sheet.activeEffects, sheet.concentration),
      rollLog: this.appendLogs(
        sheet.rollLog,
        sheet.concentration === null
          ? []
          : [logEntry(`Ended concentration: ${sheet.concentration.name}`, 'other')],
      ),
    }));
  }

  // ---- hit points ----

  setDamage(value: string): void {
    const amount = Number(value);
    if (Number.isFinite(amount) && amount >= 0) this.damageAmount.set(Math.floor(amount));
  }

  takeDamage(): void {
    const amount = this.damageAmount();
    if (amount <= 0) return;
    this.update((sheet) => this.applyDamage(sheet, amount));
  }

  heal(): void {
    const amount = this.damageAmount();
    if (amount <= 0) return;
    this.update((sheet) => {
      const hp = sheet.character.hp;
      const current = Math.min(hp.max, hp.current + amount);
      const next: SheetData = {
        ...sheet,
        character: {
          ...sheet.character,
          hp: { ...hp, current },
        },
      };
      if (hp.current !== 0 || current === 0) return next;
      return { ...next, combat: this.withDeathSaves(sheet.combat, resetDeathSaves()) };
    });
  }

  /** Temporary hit points do not stack: the player sets the pool, the sheet
   *  does not add a second one. */
  setTempHp(value: string): void {
    const temp = optionalNumber(value);
    if (temp === null) return;
    this.update((sheet) => ({
      ...sheet,
      character: {
        ...sheet.character,
        hp: { ...sheet.character.hp, temp },
      },
    }));
  }

  // ---- death saves ----

  /** The d20, the DC and the two capstones are rules, so they live in
   *  `combat.ts`; the component only writes the result and the log entry. */
  rollDeathSave(): void {
    const sheet = this.sheet();
    if (sheet === null) return;
    const bonus = effectRollBonus(sheet.effects, ['death_save'], null);
    const roll = rollD20(bonus.modifier, bonus.mode);
    const outcome = resolveDeathSave(
      {
        successes: sheet.combat.deathSaveSuccesses,
        failures: sheet.combat.deathSaveFailures,
      },
      roll,
    );
    this.showRoll({
      label: 'Death save',
      dice: [{ sides: 20, value: roll.natural }],
      total: roll.total,
    });
    this.update((current) => {
      let character = current.character;
      if (outcome.hitPoints > 0) {
        character = {
          ...character,
          hp: { ...character.hp, current: outcome.hitPoints },
        };
      }
      return {
        ...current,
        character,
        combat: this.withDeathSaves(current.combat, outcome),
        rollLog: this.appendLogs(current.rollLog, [
          {
            ...logEntry('Death save', 'save'),
            formula: d20Formula(roll.dice.length),
            total: roll.total,
            detail: outcome.label,
          },
        ]),
      };
    });
  }

  /** The manual buttons move the same counters, so a table that rolled its own
   *  dice records the result without the app deciding it. */
  adjustDeathSave(result: 'success' | 'failure', delta: number): void {
    this.update((sheet) => {
      const combat = sheet.combat;
      let key: 'deathSaveSuccesses' | 'deathSaveFailures' = 'deathSaveFailures';
      if (result === 'success') key = 'deathSaveSuccesses';
      const value = Math.max(0, Math.min(3, combat[key] + delta));
      return {
        ...sheet,
        combat: { ...combat, [key]: value },
      };
    });
  }

  private withDeathSaves(combat: CombatState, counts: DeathSaveCounts): CombatState {
    return {
      ...combat,
      deathSaveSuccesses: counts.successes,
      deathSaveFailures: counts.failures,
    };
  }

  private applyDamage(sheet: SheetData, amount: number): SheetData {
    const hp = sheet.character.hp;
    const wasDown = hp.current === 0;
    const temp = Math.max(0, hp.temp - amount);
    const overflow = Math.max(0, amount - hp.temp);
    const current = Math.max(0, hp.current - overflow);
    const character = sheet.character;
    let concentration = sheet.concentration;
    let activeEffects = sheet.activeEffects;
    let combat = sheet.combat;
    const logs: CharacterRollLogEntry[] = [logEntry(`Damage: ${amount}`, 'other')];

    if (wasDown && overflow > 0) {
      const counts = recordDeathSave(
        {
          successes: combat.deathSaveSuccesses,
          failures: combat.deathSaveFailures,
        },
        'failure',
      );
      combat = {
        ...combat,
        deathSaveSuccesses: counts.successes,
        deathSaveFailures: counts.failures,
      };
      logs.push(logEntry('Death save failure: damage at 0 hit points', 'other'));
    } else if (current === 0) {
      combat = this.withDeathSaves(combat, resetDeathSaves());
    }

    if (concentration !== null) {
      const dc = concentrationSaveDc(amount);
      const ability: AbilityCode = 'CON';
      const save = rollD20(this.saveModifier(character, ability, sheet.effects));
      logs.push({
        ...logEntry(`Concentration save (DC ${dc})`, 'save'),
        formula: 'd20',
        total: save.total,
        detail: `CON ${save.total >= dc ? 'success' : 'failure'}`,
      });
      if (save.total < dc) {
        logs.push(logEntry(`Concentration broken: ${concentration.name}`, 'other'));
        activeEffects = withoutConcentration(activeEffects, concentration);
        concentration = null;
      }
    }

    return {
      ...sheet,
      character: { ...character, hp: { ...hp, temp, current } },
      activeEffects,
      concentration,
      combat,
      rollLog: this.appendLogs(sheet.rollLog, logs),
    };
  }

  saveModifier(
    character: SheetData['character'],
    ability: AbilityCode,
    effects: readonly SheetEffect[] = [],
  ): number {
    const entry = character.abilities.find((row) => row.ability === ability);
    const modifier = abilityModifier(effectiveAbilityScore(character, ability, effects));
    if (entry?.proficient === true) return modifier + this.proficiencyBonus(character);
    return modifier;
  }

  private abilityScore(ability: AbilityCode): number {
    const character = this.character();
    if (character === null) return 10;
    return effectiveAbilityScore(character, ability, this.sheet()?.effects ?? []);
  }

  proficiencyBonus(character: SheetData['character']): number {
    const level = character.classes.reduce((sum, entry) => sum + entry.level, 0);
    return 2 + Math.floor((level - 1) / 4);
  }

  // ---- actions and rolls ----

  rollStep(action: ActionDetail, step: ActionStep, slotLevel: number | null = null): void {
    const sheet = this.sheet();
    if (sheet === null) return;
    const cast = this.castAt(action, step, slotLevel);
    const name = effectName(cast.action, cast.step);
    if (
      cast.step.kind === 'apply_effect' &&
      cast.step.concentration &&
      sheet.concentration !== null &&
      sheet.concentration.name !== name
    ) {
      this.pendingReplace.set({ action: cast.action, step: cast.step });
      return;
    }
    this.applyRoll(sheet, cast.action, cast.step);
  }

  /** The chosen slot replaces the base damage and the cost level; the step
   *  keeps its position, so the button that was pressed still rolls. */
  private castAt(
    action: ActionDetail,
    step: ActionStep,
    slotLevel: number | null,
  ): { action: ActionDetail; step: ActionStep } {
    if (slotLevel === null) return { action, step };
    const cast = spellCastAt(action, slotLevel);
    const index = action.steps.indexOf(step);
    const castStep = index === -1 ? step : cast.steps[index] ?? step;
    return { action: cast, step: castStep };
  }

  /** The player accepted ending the current concentration in favour of the
   *  pending action's effect. */
  confirmReplace(): void {
    const pending = this.pendingReplace();
    this.pendingReplace.set(null);
    const sheet = this.sheet();
    if (pending === null || sheet === null) return;
    this.applyRoll(sheet, pending.action, pending.step);
  }

  cancelReplace(): void {
    this.pendingReplace.set(null);
  }

  private applyRoll(sheet: SheetData, action: ActionDetail, step: ActionStep): void {
    if (this.character() === null) return;
    const outcome = this.rollsFor(sheet, action, step);
    // An applied effect logs itself, so it is the one step with no roll entry.
    if (outcome.entries.length === 0 && step.kind !== 'apply_effect') return;
    if (outcome.display !== null) this.showRoll(outcome.display);
    this.update((current) => this.applyAction(current, action, step, outcome.entries));
  }

  /** A roll also spends the action's costs and starts the effect its step
   *  declares. The app warns (the log says what happened) but never blocks. */
  private applyAction(
    sheet: SheetData,
    action: ActionDetail,
    step: ActionStep,
    entries: readonly CharacterRollLogEntry[],
  ): SheetData {
    let next: SheetData = {
      ...sheet,
      rollLog: this.appendLogs(sheet.rollLog, entries),
    };
    for (const cost of action.costs) next = this.applyCost(next, cost);
    if ((step.kind === 'spend' || step.kind === 'regain') && step.resource !== null) {
      const amount = step.amount ?? 1;
      next = this.adjustResource(next, step.resource, step.kind === 'spend' ? amount : -amount);
    }
    if (step.kind === 'attack' && action.ammunition !== undefined && action.ammunition !== null) {
      next = this.spendAmmunition(next, action.ammunition);
    }
    if (step.kind !== 'apply_effect') return next;
    return this.applyEffect(next, action, step);
  }

  /** A fired attack spends one piece of ammunition; the row stays at zero so
   *  the player can buy more against the same item. */
  private spendAmmunition(sheet: SheetData, ref: Ref): SheetData {
    return {
      ...sheet,
      character: {
        ...sheet.character,
        items: sheet.character.items.map((item) =>
          item.item === ref
            ? { ...item, quantity: Math.max(0, item.quantity - 1) }
            : item,
        ),
      },
    };
  }

  private applyCost(sheet: SheetData, cost: SheetData['actions'][number]['costs'][number]): SheetData {
    if (cost.kind === 'resource' && cost.resource !== null) {
      return this.adjustResource(sheet, cost.resource, cost.amount);
    }
    if (cost.kind === 'spell_slot') {
      return this.adjustSlot(sheet, cost.pool ?? 'spellcasting', cost.level ?? 1, cost.amount);
    }
    return sheet;
  }

  private adjustResource(sheet: SheetData, ref: string, amount: number): SheetData {
    return {
      ...sheet,
      resources: sheet.resources.map((resource) =>
        resource.ref === ref
          ? { ...resource, spent: Math.max(0, resource.spent + amount) }
          : resource,
      ),
    };
  }

  private adjustSlot(
    sheet: SheetData,
    pool: 'spellcasting' | 'pact',
    level: number,
    amount: number,
  ): SheetData {
    const rows = sheet.spellSlots.map((entry) => entry);
    const existing = rows.find(
      (entry) => entry.pool === pool && entry.slotLevel === level,
    );
    if (existing === undefined) {
      rows.push({
        pool,
        slotLevel: level,
        spent: Math.max(0, amount),
        shortRestGeneration: 0,
        longRestGeneration: 0,
      });
      return { ...sheet, spellSlots: rows };
    }
    return {
      ...sheet,
      spellSlots: rows.map((entry) =>
        entry.pool === pool && entry.slotLevel === level
          ? { ...entry, spent: Math.max(0, entry.spent + amount) }
          : entry,
      ),
    };
  }

  private applyEffect(
    sheet: SheetData,
    action: ActionDetail,
    step: ActionStep,
  ): SheetData {
    const name = effectName(action, step);
    const id = sheet.activeEffects.reduce((max, effect) => Math.max(max, effect.id), 0) + 1;
    const remaining = step.duration === null ? null : durationToRounds(step.duration);
    const effect = {
      id,
      spell: null,
      feature: null,
      item: null,
      name,
      durationKind: step.duration?.kind ?? 'manual',
      durationAmount: step.duration?.amount ?? null,
      remaining,
      expiresOn: step.duration?.expiresOn ?? 'turn_end',
      concentration: step.concentration,
      note: step.note,
      startedRound: sheet.combat.round,
    };
    let concentration = sheet.concentration;
    let activeEffects = sheet.activeEffects;
    if (step.concentration) {
      activeEffects = withoutConcentration(activeEffects, sheet.concentration);
      concentration = {
        spell: null,
        feature: null,
        item: null,
        name,
        startedRound: sheet.combat.round,
        durationKind: effect.durationKind,
        remaining,
        note: step.note,
      };
    }
    return {
      ...sheet,
      activeEffects: [...activeEffects, effect],
      concentration,
      rollLog: this.appendLogs(sheet.rollLog, [logEntry(`Applied: ${name}`, 'other')]),
    };
  }

  /** One entry per thing the step rolls, plus the dice the banner shows. An
   *  attack rolls its own damage too, because the pack declares the dice beside
   *  the attack; the banner shows the d20 that decided it. */
  private rollsFor(
    sheet: SheetData,
    action: ActionDetail,
    step: ActionStep,
  ): { entries: CharacterRollLogEntry[]; display: RollDisplay | null } {
    const character = sheet.character;
    if (step.kind === 'note') {
      return { entries: [logEntry(`${action.name}: ${step.label}`, 'other')], display: null };
    }
    if (step.kind === 'attack') {
      const bonus = effectRollBonus(sheet.effects, attackScopes(step), step.ability);
      const modifier = this.attackModifier(character, step, sheet.effects) + bonus.modifier;
      const roll = rollD20(modifier, bonus.mode);
      const riders = this.rollEffectDice(bonus.dice);
      return {
        entries: [
          {
            ...logEntry(`${action.name} attack`, 'attack'),
            formula: d20Formula(roll.dice.length),
            total: roll.total + riders.total,
            detail: this.rollDetail(roll, bonus, riders, sheet.effects, true),
          },
          ...this.damageEntries(action, step),
        ],
        display: {
          label: `${action.name} attack`,
          dice: roll.dice.map((value) => ({ sides: 20, value })),
          total: roll.total + riders.total,
        },
      };
    }
    if (step.kind === 'save' || step.kind === 'check') {
      const scopes = rollScopes(step.kind);
      const bonus = effectRollBonus(sheet.effects, scopes, step.ability);
      let base = step.bonus;
      if (step.ability !== null) {
        base = this.saveModifier(character, step.ability, sheet.effects);
      }
      const roll = rollD20(base + bonus.modifier, bonus.mode);
      const riders = this.rollEffectDice(bonus.dice);
      const detail = this.rollDetail(roll, bonus, riders, sheet.effects, false);
      return {
        entries: [
          {
            ...logEntry(`${action.name} ${step.kind}`, step.kind === 'save' ? 'save' : 'check'),
            formula: d20Formula(roll.dice.length),
            total: roll.total + riders.total,
            detail: withDc(step.dc, detail),
          },
        ],
        display: {
          label: `${action.name} ${step.kind}`,
          dice: roll.dice.map((value) => ({ sides: 20, value })),
          total: roll.total + riders.total,
        },
      };
    }
    if (step.kind === 'damage' || step.kind === 'heal') {
      if (step.dice === null) return { entries: [], display: null };
      const dice = step.dice;
      const roll = rollDice(dice);
      if (roll === null) return { entries: [], display: null };
      return {
        entries: [
          {
            ...logEntry(`${action.name} ${step.kind}`, 'damage'),
            formula: dice,
            total: roll.total,
            detail: roll.dice.join(', '),
          },
        ],
        display: {
          label: `${action.name} ${step.kind}`,
          dice: roll.dice.map((value) => ({ sides: diceSides(dice), value })),
          total: roll.total,
        },
      };
    }
    if (step.kind === 'spend' || step.kind === 'regain') {
      return { entries: [logEntry(`${action.name}: ${step.label}`, 'other')], display: null };
    }
    return { entries: [], display: null };
  }

  /** Attack proficiency is not save proficiency: a weapon adds PB when the
   *  character is trained with its category, a spell attack always. */
  private attackModifier(
    character: SheetData['character'],
    step: ActionStep,
    effects: readonly SheetEffect[],
  ): number {
    if (step.ability === null) return step.bonus;
    const base =
      abilityModifier(effectiveAbilityScore(character, step.ability, effects)) + step.bonus;
    if (step.proficiency === 'none') return base;
    return base + this.proficiencyBonus(character);
  }

  /** Effect dice are part of the logged total; the log still names each one. */
  private rollEffectDice(
    dice: readonly SheetEffectRollModifier[],
  ): { total: number; notes: string[] } {
    let total = 0;
    const notes: string[] = [];
    for (const rider of dice) {
      if (rider.dice === null) continue;
      const roll = rollDice(rider.dice);
      if (roll === null) continue;
      total += roll.total;
      if (rider.damageType === null) {
        notes.push(rider.dice);
        continue;
      }
      notes.push(`${rider.dice} ${shortRef(rider.damageType)}`);
    }
    return { total, notes };
  }

  /** A d20 with advantage logs both dice, and every named modifier stays in the
   *  detail instead of being silently folded into the total. */
  private rollDetail(
    roll: { dice: number[]; natural: number },
    bonus: ReturnType<typeof effectRollBonus>,
    riders: { total: number; notes: string[] },
    effects: readonly SheetEffect[],
    attack: boolean,
  ): string | null {
    const parts: string[] = [];
    if (roll.dice.length > 1) parts.push(`d20: ${roll.dice.join(', ')}`);
    if (attack) {
      const threshold = criticalThreshold(effects);
      if (roll.natural >= threshold) {
        parts.push(`critical (${threshold}-20)`);
      } else if (roll.natural === 1) {
        parts.push('natural 1');
      }
    }
    for (const note of bonus.notes) parts.push(note);
    for (const note of riders.notes) parts.push(note);
    if (parts.length === 0) return null;
    return parts.join(' · ');
  }

  private damageEntries(
    action: ActionDetail,
    step: ActionStep,
  ): CharacterRollLogEntry[] {
    const entries: CharacterRollLogEntry[] = [];
    for (const damage of step.damage) {
      const roll = rollDice(damage.dice);
      if (roll === null) continue;
      entries.push({
        ...logEntry(`${action.name} damage`, 'damage'),
        formula: damage.dice,
        total: roll.total + step.damageBonus,
        detail: shortRef(damage.type),
      });
    }
    return entries;
  }

  /** The Attack action grants one roll per weapon attack; log each. */
  rollAll(action: ActionDetail, step: ActionStep, slotLevel: number | null = null): void {
    const count = action.attacks ?? 1;
    for (let index = 0; index < count; index += 1) this.rollStep(action, step, slotLevel);
  }

  /** The dice banner: the faces tumble for a moment, then settle on what the
   *  roll already produced. The animation never changes the result. */
  private showRoll(display: RollDisplay): void {
    if (this.rollTimer !== null) clearInterval(this.rollTimer);
    this.rollDisplay.set(display);
    this.shownDice.set(display.dice);
    this.rolling.set(true);
    let ticks = 0;
    this.rollTimer = setInterval(() => {
      ticks += 1;
      if (ticks >= 8) {
        this.stopRoll();
        return;
      }
      this.shownDice.set(
        display.dice.map((die) => ({ ...die, value: randomFace(die.sides) })),
      );
    }, 70);
  }

  clearRoll(): void {
    this.stopRoll();
    this.rollDisplay.set(null);
    this.shownDice.set([]);
  }

  private stopRoll(): void {
    if (this.rollTimer !== null) clearInterval(this.rollTimer);
    this.rollTimer = null;
    const display = this.rollDisplay();
    if (display !== null) this.shownDice.set(display.dice);
    this.rolling.set(false);
  }

  ngOnDestroy(): void {
    this.stopRoll();
    if (this.saveTimer !== null) clearTimeout(this.saveTimer);
  }

  // ---- save ----

  private update(update: (sheet: SheetData) => SheetData): void {
    const current = this.sheet();
    if (current === null) return;
    const next = update(current);
    this.sheet.set(next);
    this.scheduleSave(next);
  }

  private scheduleSave(sheet: SheetData): void {
    if (this.saveTimer !== null) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.characters
        .saveCombatState(this.uuid(), {
          hp: sheet.character.hp,
          inspiration: sheet.character.inspiration,
          rests: sheet.character.rests,
          items: sheet.character.items,
          resources: sheet.resources.map((resource) => ({
            resource: resource.ref,
            spent: resource.spent,
            maxOverride: resource.maxOverride,
            shortRestGeneration: resource.shortRestGeneration,
            longRestGeneration: resource.longRestGeneration,
          })),
          activeEffects: sheet.activeEffects,
          concentration: sheet.concentration,
          combat: sheet.combat,
          conditions: sheet.conditions,
          uses: sheet.uses,
          spellSlots: sheet.spellSlots,
          rollLog: sheet.rollLog,
          armourClassOverride: sheet.character.rules.armourClassOverride,
          speedOverride: sheet.character.rules.speedOverride,
        })
        .catch((error) => this.problems.set([messageOf(error)]));
    }, 400);
  }

  private appendLogs(
    log: readonly CharacterRollLogEntry[],
    entries: readonly CharacterRollLogEntry[],
  ): CharacterRollLogEntry[] {
    return [...log, ...entries].slice(-200);
  }
}

const ABILITY_NAMES: Record<AbilityCode, string> = {
  STR: 'Strength',
  DEX: 'Dexterity',
  CON: 'Constitution',
  INT: 'Intelligence',
  WIS: 'Wisdom',
  CHA: 'Charisma',
};

const RECOVERY_LABELS: Record<ResourceRecoveryEvent, string> = {
  short_rest: 'Short rest',
  long_rest: 'Long rest',
  turn_start: 'Start of turn',
  initiative: 'Initiative',
  manual: 'Manual',
};

const ARMOUR_LABELS: Record<ArmourType, string> = {
  light: 'Light armour',
  medium: 'Medium armour',
  heavy: 'Heavy armour',
  shield: 'Shields',
};

const WEAPON_LABELS: Record<WeaponCategory, string> = {
  simple_melee: 'Simple melee',
  simple_ranged: 'Simple ranged',
  martial_melee: 'Martial melee',
  martial_ranged: 'Martial ranged',
};

const ACTIVATION_LABELS: Record<ActionDetail['activation'], string> = {
  action: 'Action',
  bonus_action: 'Bonus action',
  reaction: 'Reaction',
  free: 'Free',
  manual: 'Manual',
};

const DURATION_LABELS: Record<ActiveEffect['durationKind'], string> = {
  rounds: 'Rounds',
  minutes: 'Minutes',
  hours: 'Hours',
  until_rest: 'Until a rest',
  until_save: 'Until a save',
  until_dispelled: 'Until dispelled',
  permanent: 'Permanent',
  manual: 'Manual',
};

const EXPIRY_LABELS: Record<ActiveEffect['expiresOn'], string> = {
  turn_start: 'start of turn',
  turn_end: 'end of turn',
};

const STEP_LABELS: Record<ActionStep['kind'], (step: ActionStep) => string> = {
  attack: (step) =>
    join('Attack', step.label, damageText(step.damage) + bonusText(step.damageBonus)),
  damage: (step) => join('Damage', step.label, step.dice || damageText(step.damage)),
  heal: (step) => join('Heal', step.label, step.dice),
  save: (step) => join('Save', step.ability, step.label) + dcSuffix(step.dc),
  check: (step) => join('Check', step.ability, step.label) + dcSuffix(step.dc),
  apply_effect: (step) => join('Apply', step.label || 'effect'),
  spend: () => 'Spend',
  regain: () => 'Regain',
  note: () => 'Log note',
};

function damageText(damage: ActionStep['damage']): string {
  return damage.map((entry) => `${entry.dice} ${shortRef(entry.type)}`).join(' + ');
}

function bonusText(bonus: number): string {
  if (bonus === 0) return '';
  if (bonus > 0) return ` +${bonus}`;
  return ` ${bonus}`;
}

function dcSuffix(dc: number | null): string {
  if (dc === null) return '';
  return ` · DC ${dc}`;
}

function titleCase(value: string): string {
  if (value === '') return value;
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function shortRef(ref: string): string {
  const slash = ref.lastIndexOf('/');
  if (slash === -1) return ref.replaceAll('-', ' ');
  return ref.slice(slash + 1).replaceAll('-', ' ');
}

function join(...parts: (string | null | undefined)[]): string {
  return parts
    .filter((part) => part !== null && part !== undefined && part !== '')
    .join(' · ');
}

function effectName(action: ActionDetail, step: ActionStep): string {
  if (step.label === '') return action.name;
  return step.label;
}

function attackScopes(step: ActionStep): EffectRollScope[] {
  if (step.proficiency === 'spell') {
    return ['attack_roll', 'spell_attack', 'all_attacks'];
  }
  if (step.proficiency === 'weapon') {
    return ['attack_roll', 'weapon_attack', 'all_attacks'];
  }
  return ['attack_roll', 'all_attacks'];
}

function rollScopes(kind: 'save' | 'check'): EffectRollScope[] {
  if (kind === 'save') return ['save'];
  return ['ability_check'];
}

function d20Formula(diceCount: number): string {
  if (diceCount > 1) return '2d20';
  return 'd20';
}

function diceSides(formula: string): number {
  const match = /d(\d+)/i.exec(formula);
  if (match === null) return 20;
  return Number(match[1]);
}

function randomFace(sides: number): number {
  return 1 + Math.floor(Math.random() * sides);
}

function withDc(dc: number | null, detail: string | null): string | null {
  if (dc === null) return detail;
  return join(`DC ${dc}`, detail);
}

function rollText(roll: SheetEffectRollModifier): string {
  const label = roll.scope.replaceAll('_', ' ');
  if (roll.kind === 'flat') return `${label} ${signedText(roll.amount)}`;
  if (roll.kind === 'dice') return `${label} ${roll.dice ?? 'dice'}`;
  return `${label} ${roll.kind}`;
}

function signedText(value: number): string {
  if (value > 0) return `+${value}`;
  return `${value}`;
}

/** An effect that needed concentration ends with it. */
function withoutConcentration(
  effects: readonly ActiveEffect[],
  concentration: { name: string } | null,
): ActiveEffect[] {
  if (concentration === null) return [...effects];
  return effects.filter(
    (effect) => !(effect.concentration && effect.name === concentration.name),
  );
}

function recovered(
  resource: SheetData['resources'][number],
  event: 'short_rest' | 'long_rest',
): number {
  const recovery = resource.recovery.find((entry) => entry.event === event);
  if (recovery === undefined) return resource.spent;
  if (recovery.amount === undefined) return 0;
  return Math.max(0, resource.spent - recovery.amount);
}

function optionalNumber(value: string): number | null {
  if (value.trim() === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) return null;
  return Math.floor(number);
}

function logEntry(
  label: string,
  kind: CharacterRollLogEntry['kind'],
): CharacterRollLogEntry {  return {
    id: 0,
    createdAt: new Date().toISOString(),
    label,
    kind,
    formula: null,
    total: null,
    detail: null,
    seed: null,
    sourceName: null,
  };
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return 'the sheet could not be saved';
}
