import {
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  computed,
  effect as watch,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom, skip } from 'rxjs';

import { CharactersService } from '@/characters/characters.service';
import { customItemContent } from '@/characters/customItems';
import { proseSections, type ProseSection } from '@/characters/prose';
import { mitigationFlat, rerollBonus, spellCastAt } from '@/characters/actions';
import { rollLogIsFresh } from '@/characters/rollLog';
import {
  abilityModifier,
  concentrationSaveDc,
  deathSaveState,
  durationFromRounds,
  durationRoundsFromProse,
  durationToRounds,
  nextTurn,
  resetDeathSaves,
  resolveDeathSave,
  resourceMax,
  rollD20,
  rollDice,
  tickConditions,
  tickEffects,
  type D20Roll,
  type DeathSaveOutcome,
  type ResourceContext,
} from '@/characters/combat';
import { planRoll, type RollMode } from '@/characters/advantage';
import { AdvantageService } from '@/data/advantage.service';
import {
  ADVANTAGE_PREFERENCES,
  ROLL_KINDS,
  type AdvantagePreference,
  type RollKind,
} from '@/models/Advantage';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import {
  criticalThreshold,
  deriveSheet,
  effectRollBonus,
  effectiveAbilityScore,
  liveEffects,
  proficiencyBonusFor,
  type EffectRollBonus,
  type RollContext,
} from '@/characters/derive';
import { HomebrewItemForm, type CreatedItem } from '@/components/homebrew-item-form/homebrew-item-form';
import { HomebrewService } from '@/homebrew/homebrew.service';
import type { ItemFormOptions } from '@/models/CustomItem';
import type { MessageKey } from '@/i18n/en';
import type { DisplayText, MessageRef } from '@/i18n/messages';
import { LocaleService } from '@/locale/locale.service';
import type {
  ActionDetail,
  ActionStep,
  ActiveEffect,
  CharacterActionUse,
  EffectRollScope,
  RestTrigger,
  SheetData,
  SheetEffect,
  SheetEffectRollModifier,
  SheetActionMitigation,
  SheetActionReroll,
  SheetFeatureContent,
  SheetMetamagicContent,
  SheetSlotRestore,
  SheetSpellContent,
  SkillSummary,
} from '@/models/Sheet';
import type { CharacterCondition, CharacterItem, CharacterRollLogEntry } from '@/models/Character';
import { ABILITY_CODES } from '@/models/Character';
import type { AbilityCode, Ref } from '@/models/ContentPack';
import type { PackResourceTerm } from '@/models/Sheet';
import { abilityShortLabel, languageLabel, skillLabel, toolLabel } from '@/i18n/vocabulary';
import type { Translate } from '@/packs/diagnostics';
import {
  abilityGroups,
  actionGroups,
  actionOverrideFor,
  actionSections,
  activationOf,
  carriedWeight,
  chosenOptions,
  classLine,
  concentrationRounds,
  deathState,
  featureGroups,
  hpStatus,
  inventoryRows,
  isTracker,
  passiveRank,
  passiveRows,
  resourceForAction,
  slotLevels,
  slotRows,
  spellActionFor,
  spellGroupLabel,
  spellGroupsByLevel,
  spellLevels,
  spellRowKey,
  spellRows,
  totalLevel,
  untrainedArmour,
  visibleActions,
  visibleMentions,
  type ActionFilter,
  type ActionRowGroup,
  type FeatureGroup,
  type InventoryRow,
  type SpellRow,
} from '@/characters/sheetViews';
import {
  d20Dice,
  d20Formula,
  diceSides,
  diceSum,
  randomFace,
  tumbles,
  type RollDie,
  type RollLine,
} from '@/characters/sheetDice';
import {
  ABILITY_NAMES,
  ACTIVATION_LABELS,
  ARMOUR_LABELS,
  DURATION_LABELS,
  EXPIRY_LABELS,
  INTERVAL_LABELS,
  PASSIVE_SPOTLIGHT,
  RECOVERY_LABELS,
  RELATION_LABELS,
  ROLL_KIND_LABELS,
  SCOPE_LABELS,
  SENSE_LABELS,
  SOURCE_LABELS,
  SPEED_LABELS,
  STEP_LABELS,
  WEAPON_LABELS,
  conditionLabel,
  damageLabel,
  join,
  shortRef,
  weaponPropertyLabel,
  type RenderText,
} from '@/characters/sheetText';
import {
  adjustResource,
  recovered,
  regain,
  resourceContext,
  resourceMax as sheetResourceMax,
  setResourceMax,
  slotBudget,
  spend,
  spendAmmunition,
  spendSlot,
  spendUse,
  stepAmount,
} from '@/characters/sheetResources';
import {
  adjustDeathSave,
  applyDamage,
  applyDeathSave,
  setTempHp,
  withDeathSaves,
  withHealing,
  withRegained,
} from '@/characters/sheetHp';
import { appendLogs, logMessage } from '@/characters/sheetLog';

/** The local sheet. It rolls what the content declares and tracks the state a
 *  player would otherwise keep on paper; it never decides whether an attack
 *  hits or whether a reaction is legal. */
/** A pressed action that has not happened yet: nothing is spent or applied. */
interface PendingCast {
  action: ActionDetail;
  step: ActionStep;
  effects: readonly ActionStep[];
  after?: () => void;
}

/** A d20 roll waiting for the player to say how many dice. */
interface PendingRoll {
  label: string;
  kind: RollKind;
  suggested: RollMode;
  /** The effects that grant advantage or disadvantage. */
  effects: MessageRef[];
  run: (mode: RollMode) => void;
}

/** What a d20 roll needs to know before it is thrown. */
interface D20Request {
  kind: RollKind;
  label: MessageRef;
  scopes: readonly EffectRollScope[];
  ability: AbilityCode | null;
  proficient: boolean;
  run: (mode: RollMode) => void;
}

/** What the roll banner shows: the dice as rolled, everything the sheet adds
 *  to them, and the number they add up to. The animation only changes the
 *  faces on screen. */
interface RollDisplay {
  label: string;
  dice: RollDie[];
  /** The total minus the faces: the character's bonus, an effect's bonus and
   *  any dice a rider contributed, in one number that keeps the sum honest. */
  modifier: number;
  total: number;
  extra: RollLine[];
  /** Why there are two dice. */
  why?: string;
}

/** The sheet is one page with one section on screen; the URL names the
 *  section so a reload or the Edit link lands on the same one. */
export type SheetView = 'overview' | 'actions' | 'spells' | 'inventory' | 'features';

interface ViewTab {
  view: SheetView;
  label: MessageKey;
}

const VIEW_TABS: ViewTab[] = [
  { view: 'overview', label: 'sheet.tab.overview' },
  { view: 'actions', label: 'sheet.tab.actions' },
  { view: 'spells', label: 'sheet.tab.spells' },
  { view: 'inventory', label: 'sheet.tab.inventory' },
  { view: 'features', label: 'sheet.tab.features' },
];

const DEFAULT_VIEW: SheetView = 'overview';

/** The tumble a roll takes before it settles: 20 ticks of 50 ms, one second. */
const ROLL_TICK_MS = 50;
const ROLL_TICKS = 20;

function viewOf(value: string | null): SheetView {
  const match = VIEW_TABS.find((tab) => tab.view === value);
  if (match === undefined) return DEFAULT_VIEW;
  return match.view;
}

@Component({
  selector: 'app-character-sheet-page',
  imports: [MatButtonModule, MatButtonToggleModule, MatFormFieldModule, MatSelectModule, RouterLink],
  templateUrl: './character-sheet-page.html',
  styleUrl: './character-sheet-page.scss',
})
export class CharacterSheetPage implements OnInit, OnDestroy {
  private readonly characters = inject(CharactersService);
  protected readonly locale = inject(LocaleService);
  private readonly dialog = inject(MatDialog);
  private readonly homebrew = inject(HomebrewService);
  /** The catalogue bound to this component; the label helpers take a
   *  `Translate` so the same rule serves the view and the log builders. */
  private readonly t: Translate = (message) => this.locale.t(message);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private rollTimer: ReturnType<typeof setInterval> | null = null;
  /** A result the card would answer is written when the tumble settles. */
  private rollSettled: (() => void) | null = null;
  private logClockTimer: ReturnType<typeof setInterval> | null = null;

  readonly uuid = input.required<string>();
  readonly sheet = signal<SheetData | null>(null);
  /** A minute tick lets the roll log's five-hour window close without a new
   *  roll; the log itself is not a signal of the wall clock. */
  private readonly logClock = signal(Date.now());
  readonly problems = signal<string[]>([]);
  readonly notice = signal<string | null>(null);
  readonly damageAmount = signal(0);
  /** A rest is confirmed before it runs: a short rest asks for hit dice, a
   *  long rest states what it restores. */
  readonly restPrompt = signal<'short' | 'long' | null>(null);
  readonly hitDice = signal(0);
  /** Damage while concentrating asks the player for the save the sheet used to
   *  roll for them. */
  readonly pendingConcentrationSave = signal<{ dc: number; amount: number } | null>(null);
  /** A condition's or a spell's name opens the text behind it; a spell keeps
   *  its sections ("At Higher Levels") instead of one flat paragraph. */
  readonly conditionInfo = signal<{
    name: string;
    description: string;
    sections?: ProseSection[];
  } | null>(null);
  readonly deathSavePips = [1, 2, 3];
  /** A character with no spellcasting class, cantrip or spell has no spell
   *  list to open, so the tab is not offered. */
  readonly canCast = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return false;
    if (sheet.spells.length > 0) return true;
    return (this.derived()?.spellcasting.length ?? 0) > 0;
  });
  readonly views = computed(() =>
    VIEW_TABS.filter((tab) => tab.view !== 'spells' || this.canCast()),
  );
  readonly activeView = signal<SheetView>(
    viewOf(this.route.snapshot.queryParamMap.get('view')),
  );
  /** One feature's rules text is open at a time, like a spell row. */
  readonly expandedFeature = signal<string | null>(null);
  /** One chosen slot level per spell action ref; absent means the base level. */
  readonly castLevels = signal<Record<string, number>>({});
  /** The spell and Metamagic option being picked for a "cast with Metamagic". */
  readonly metamagicCast = signal<{
    spell: SheetSpellContent;
    level: number;
    ref: string;
    explain: boolean;
  } | null>(null);
  /** One chosen damage type per spell action ref, for a spell's own choice. */
  readonly castDamageTypes = signal<Record<string, string>>({});
  /** An action whose effect would replace a live concentration waits here for
   *  the player's answer instead of replacing it silently. */
  readonly pendingReplace = signal<PendingCast | null>(null);
  /** A cast waiting for the player to say whether it lands on this sheet. */
  readonly pendingTarget = signal<PendingCast | null>(null);

  /** The last roll, shown above every view so a cast on the Spells tab is as
   *  visible as an attack on the Combat tab. */
  readonly rollDisplay = signal<RollDisplay | null>(null);
  /** The faces currently on screen; the animation changes only these. */
  readonly shownDice = signal<RollDie[]>([]);
  /** The damage lines under the main roll, tumbling with it. */
  readonly shownExtra = signal<RollLine[]>([]);
  readonly rolling = signal(false);
  /** Limited riders already spent this turn and since the last rest. */
  private readonly usedTurn = signal<ReadonlySet<number>>(new Set());
  private readonly usedRest = signal<ReadonlySet<number>>(new Set());
  /** The faces as they read, so the arithmetic on screen matches the dice
   *  during the tumble and not only after it settles. */
  readonly shownTotal = computed(() => diceSum(this.shownDice()));
  readonly pairRolled = computed(() => this.shownDice().some((die) => die.kept));
  private readonly advantage = inject(AdvantageService);
  readonly pendingRolls = signal<readonly PendingRoll[]>([]);
  readonly pendingRoll = computed(() => this.pendingRolls()[0] ?? null);
  readonly chosenMode = linkedSignal<RollMode>(() => this.pendingRoll()?.suggested ?? 'normal');
  readonly rollModes: readonly RollMode[] = ['disadvantage', 'normal', 'advantage'];
  readonly rollKinds = ROLL_KINDS;
  readonly preferences = ADVANTAGE_PREFERENCES;
  private readonly rollConfirm = viewChild('rollConfirm', {
    read: ElementRef<HTMLElement>,
  });
  private readonly targetConfirm = viewChild('targetConfirm', {
    read: ElementRef<HTMLElement>,
  });
  /** Read by the card the running roll builds. */
  private rollReason: string | null = null;
  /** The action table's filter chip; `all` keeps every row. */
  readonly actionFilter = signal<ActionFilter>('all');
  readonly actionFilters: readonly { filter: ActionFilter; label: MessageKey }[] = [
    { filter: 'all', label: 'sheet.filter.all' },
    { filter: 'attack', label: 'sheet.filter.attack' },
    { filter: 'action', label: 'sheet.activation.action' },
    { filter: 'bonus_action', label: 'sheet.activation.bonus' },
    { filter: 'reaction', label: 'sheet.activation.reaction' },
    { filter: 'other', label: 'sheet.filter.other' },
    { filter: 'limited', label: 'sheet.filter.limited' },
  ];

  readonly character = computed(() => this.sheet()?.character ?? null);

  readonly totalLevel = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return 0;
    return totalLevel(sheet);
  });

  readonly classLine = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return null;
    return classLine(sheet);
  });

  readonly hpStatus = computed<'bloodied' | null>(() => {
    const sheet = this.sheet();
    if (sheet === null) return null;
    return hpStatus(sheet);
  });

  /** A multiclass spends the largest hit die it has and adds CON to each one. */
  readonly maxHitDice = computed(() => this.totalLevel());
  readonly hitDieSize = computed(() => {
    const dice = (this.sheet()?.classes ?? []).map((entry) => entry.hitDie);
    return dice.length === 0 ? 6 : Math.max(...dice);
  });
  private readonly conModifier = computed(() => {
    const character = this.character();
    if (character === null) return 0;
    return abilityModifier(
      effectiveAbilityScore(character, 'CON', this.sheet()?.effects ?? []),
    );
  });

  /** At 0 hit points the death saves live in the header, so they are visible
   *  from every tab rather than only the overview. */
  readonly isDown = computed(() => (this.character()?.hp.current ?? 1) === 0);
  readonly deathSaves = computed(() => {
    const combat = this.sheet()?.combat;
    return {
      successes: combat?.deathSaveSuccesses ?? 0,
      failures: combat?.deathSaveFailures ?? 0,
    };
  });

  /** Three failures kill and three successes stabilize; the card stops rolling
   *  at either, and only a correction (the step buttons) moves the count. */
  readonly deathOutcome = computed(() => deathSaveState(this.deathSaves()));
  readonly deathState = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return this.locale.t({ key: 'sheet.death.rolling' });
    return deathState(sheet, this.t);
  });

  readonly acOverridden = computed(
    () => this.character()?.rules.armourClassOverride !== null
      && this.character()?.rules.armourClassOverride !== undefined,
  );

  readonly speedOverridden = computed(
    () => this.character()?.rules.speedOverride !== null
      && this.character()?.rules.speedOverride !== undefined,
  );

  readonly recentLog = computed(() => {
    const now = this.logClock();
    return [...(this.sheet()?.rollLog ?? [])]
      .filter((entry) => rollLogIsFresh(entry, now))
      .reverse();
  });

  /** One row per carried item: content for the name, weight and price, the
   *  character for how many and whether they are equipped. The order is the
   *  sheet's priority, not the pack's. */
  readonly inventoryRows = computed<InventoryRow[]>(() => {
    const sheet = this.sheet();
    if (sheet === null) return [];
    return inventoryRows(sheet);
  });

  readonly carriedWeight = computed(() => carriedWeight(this.inventoryRows()));

  readonly trainingRows = computed(() => {
    const training = this.sheet()?.training;
    if (training === undefined) return [];
    return [
      {
        label: this.locale.t({ key: 'sheet.training.armour' }),
        values: training.armourTypes.map((type) =>
          this.locale.t({ key: ARMOUR_LABELS[type] }),
        ),
      },
      {
        label: this.locale.t({ key: 'sheet.training.weapons' }),
        values: training.weaponCategories.map((code) =>
          this.locale.t({ key: WEAPON_LABELS[code] }),
        ),
      },
      { label: this.locale.t({ key: 'sheet.training.tools' }), values: training.tools.map((entry) => toolLabel(entry.ref, entry.name, this.t)) },
      {
        label: this.locale.t({ key: 'sheet.training.languages' }),
        values: training.languages.map((entry) => languageLabel(entry.ref, entry.name, this.t)),
      },
    ].filter((row) => row.values.length > 0);
  });

  /** Worn armour outside the character's training is a note, not a block. */
  readonly untrainedArmour = computed<InventoryRow[]>(() => {
    const sheet = this.sheet();
    if (sheet === null) return [];
    return untrainedArmour(sheet, this.inventoryRows());
  });

  readonly identityRows = computed(() => {
    const identity = this.sheet()?.character.identity;
    if (identity === undefined) return [];
    return [
      { label: this.locale.t({ key: 'details.identity.alignment' }), value: identity.alignment },
      { label: this.locale.t({ key: 'details.identity.appearance' }), value: identity.appearance },
      {
        label: this.locale.t({ key: 'details.identity.personality' }),
        value: identity.personalityTraits,
      },
      { label: this.locale.t({ key: 'details.identity.ideals' }), value: identity.ideals },
      { label: this.locale.t({ key: 'details.identity.bonds' }), value: identity.bonds },
      { label: this.locale.t({ key: 'details.identity.flaws' }), value: identity.flaws },
      { label: this.locale.t({ key: 'details.identity.backstory' }), value: identity.backstory },
    ].filter((row) => (row.value ?? '').trim() !== '');
  });

  readonly experienceText = computed(() => {
    const xp = this.character()?.experiencePoints;
    if (xp === null || xp === undefined) {
      return this.locale.t({ key: 'sheet.milestone' });
    }
    return this.locale.t({ key: 'sheet.experienceValue', values: { xp } });
  });

  /** The chosen option features of a feature, or null when it has none. */
  chosenOptions(feature: SheetFeatureContent): SheetFeatureContent[] | null {
    const sheet = this.sheet();
    if (sheet === null) return null;
    return chosenOptions(sheet, feature);
  }

  readonly featureGroups = computed<FeatureGroup[]>(() => {
    const sheet = this.sheet();
    if (sheet === null) return [];
    return featureGroups(sheet, this.t);
  });

  /** The chosen option names, for the row a player scans before expanding. */
  chosenOptionNames(feature: SheetFeatureContent): string {
    const names = this.chosenOptions(feature)?.map((option) => option.name) ?? [];
    return [...names, ...this.chosenMetamagics(feature)].join(' · ');
  }

  /** The Metamagic options this feature's picks name. The pick stores the ref
   *  in `valueText`, so the installed option supplies the name. */
  private chosenMetamagics(feature: SheetFeatureContent): string[] {
    const options = this.sheet()?.metamagics ?? [];
    const refs = new Set(
      (this.character()?.featureChoices ?? [])
        .filter((pick) => pick.feature === feature.ref && 'valueText' in pick.payload)
        .map((pick) => ('valueText' in pick.payload ? pick.payload.valueText : '')),
    );
    return options
      .filter((option) => refs.has(option.ref))
      .map((option) => option.name);
  }

  /** The rows the Features tab actually lists, after nesting chosen options. */
  readonly featureCount = computed(() =>
    this.featureGroups().reduce((sum, group) => sum + group.rows.length, 0),
  );

  /** One card per class of action. A row is kept only when it rolls or spends
   *  something; the log-only standard actions become a mention. */
  readonly actionGroups = computed<ActionRowGroup[]>(() => {
    const sheet = this.sheet();
    if (sheet === null) return [];
    return actionGroups(sheet, this.t);
  });

  readonly rowCount = computed(() =>
    this.actionGroups().reduce((sum, group) => sum + group.rows.length, 0),
  );

  /** The table reads one flat list: every row already names its activation, so
   *  the group headings only order the old list. */
  readonly actionRows = computed(() => this.actionGroups().flatMap((group) => group.rows));
  readonly actionMentions = computed(() =>
    this.actionGroups().flatMap((group) => group.mentions),
  );
  /** The filters narrow the mentions too, so a log-only bonus action follows its
   *  own section instead of floating under every table. */
  readonly visibleMentions = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return [];
    return visibleMentions(sheet, this.actionMentions(), this.actionFilter());
  });
  /** One table per activation, in the order a turn spends them: a bonus action
   *  and a reaction sit under the actions, never mixed into them. A pool row
   *  keeps its prose cost on its subtitle but waits under Other: it is a
   *  tracker, not an attack. A log-only action is a mention in the section its
   *  activation names, not a line under the whole table. */
  readonly actionSections = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return [];
    return actionSections(sheet, this.actionGroups(), this.actionFilter());
  });

  readonly visibleActions = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return [];
    return visibleActions(sheet, this.actionRows(), this.actionFilter());
  });

  /** A pool row spends a tracker: it belongs with the other trackers. */
  private isTracker(action: ActionDetail): boolean {
    const sheet = this.sheet();
    if (sheet === null) return false;
    return isTracker(sheet, action);
  }

  /** The Spells tab is one table per cast level; the chips choose which levels
   *  are open. Null means every level. */
  readonly spellFilter = signal<number | null>(null);
  readonly spellLevels = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return [];
    return spellLevels(sheet);
  });
  readonly spellGroupsByLevel = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return [];
    return spellGroupsByLevel(sheet, this.spellFilter(), this.t);
  });

  /** One row per cast level: every slot level the character has at or above
   *  the spell's own level, or the base level when nothing is spent. */
  spellRows(spell: SheetSpellContent): SpellRow[] {
    const sheet = this.sheet();
    if (sheet === null) return [];
    return spellRows(sheet, spell);
  }

  readonly derived = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return null;
    return deriveSheet(sheet);
  });

  /** The movement modes the character has beyond walking, as the glance prints
   *  them. A mode's row is a delta from Speed, so Roving reads as 30 ft. */
  readonly extraSpeedList = computed(() => {
    const speeds = (this.derived()?.speeds ?? []).filter(
      (entry) => entry.kind !== 'walk',
    );
    return speeds
      .map((entry) => {
        const kind = this.locale.t({ key: SPEED_LABELS[entry.kind] });
        const value = this.locale.t({
          key: 'sheet.speedFeet',
          values: { value: entry.value },
        });
        return `${kind} ${value}`;
      })
      .join(' · ');
  });

  readonly senseList = computed(() =>
    (this.derived()?.senses ?? [])
      .map((entry) =>
        this.locale.t({
          key: 'sheet.effect.sense',
          values: {
            kind: this.locale.t({ key: SENSE_LABELS[entry.kind] }),
            range: entry.rangeFeet,
          },
        }),
      )
      .join(' · '),
  );

  /** Every skill has a passive score. The three a table asks for by name lead
   *  the list and carry the accent; the rest follow in one alphabetical run
   *  rather than scattered through the skills. */
  readonly passiveRows = computed(() => {
    const derived = this.derived();
    if (derived === null) return [];
    return passiveRows(derived);
  });

  readonly abilityGroups = computed(() => {
    const sheet = this.sheet();
    const derived = this.derived();
    if (sheet === null || derived === null) return [];
    return abilityGroups(sheet, derived, this.t);
  });

  signed(value: number): string {
    if (value > 0) return `+${value}`;
    return `${value}`;
  }

  lineFaces(line: RollLine): number {
    return diceSum(line.dice);
  }

  /** A condition is a global row whose slug is language-neutral, so the
   *  catalogue names it. A pack's own condition falls back to its slug. */
  conditionName(ref: string): string {
    return conditionLabel(ref, this.t);
  }

  /** The installed text for a condition, shown when its name is pressed. */
  showCondition(ref: string): void {
    const content = this.sheet()?.conditionContent.find((entry) => entry.ref === ref);
    this.conditionInfo.set({
      name: this.conditionName(ref),
      description:
        content?.description ?? this.locale.t({ key: 'sheet.noText' }),
    });
  }

  closeCondition(): void {
    this.conditionInfo.set(null);
  }

  /** A spell's name opens its rules text, the way a condition's does. */
  showSpell(spell: SheetSpellContent): void {
    const sections = this.spellSections(spell);
    this.conditionInfo.set({
      name: spell.name,
      description: spell.description ?? '',
      sections,
    });
  }

  spellSections(spell: SheetSpellContent): ProseSection[] {
    return proseSections(spell.description);
  }

  /** A skill is rules vocabulary: the catalogue names the standard ones and a
   *  pack's own skill keeps the name the pack gave it. */
  skillName(skill: SkillSummary): string {
    return skillLabel(skill.ref, skill.name, this.t);
  }

  /** The circle says at a glance whether the skill is trained; its title says
   *  which of the two ranks the ring stands for. */
  skillProficiencyTitle(skill: SkillSummary): string {
    if (skill.expertise) return this.locale.t({ key: 'sheet.expertiseHint' });
    return this.locale.t({ key: 'sheet.proficientHint' });
  }

  abilityName(ability: AbilityCode): string {
    return this.locale.t({ key: ABILITY_NAMES[ability] });
  }


  isSpotlightPassive(passive: { ref: string }): boolean {
    return passiveRank(passive.ref) < PASSIVE_SPOTLIGHT.length;
  }

  /** The spell slots of one level, so the Spells tab can show the row the
   *  level spends from. */
  slotsForLevel(
    level: number,
  ): { pool: 'spellcasting' | 'pact'; level: number; max: number; spent: number }[] {
    return this.slotRows().filter((slot) => slot.level === level);
  }

  slotPips(slot: { max: number }): number[] {
    return Array.from({ length: slot.max }, (_, index) => index);
  }

  /** A pip is one slot: an empty one spends it, a used one gives it back. */
  spendSlotPip(slot: { pool: 'spellcasting' | 'pact'; level: number; max: number; spent: number }, index: number): void {
    if (index < slot.spent) {
      this.spendSlot(slot, -1);
      return;
    }
    this.spendSlot(slot, 1);
  }

  /** The rounds a concentration has, and how many are left: the effect keeps
   *  the original duration, the state keeps the countdown. */
  readonly concentrationRounds = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return null;
    return concentrationRounds(sheet);
  });

  /** Marks for the concentration countdown. An hour of concentration would be
   *  600 marks, so only a countable duration is drawn as marks. */
  roundMarks(total: number): number[] {
    if (total <= 0 || total > 20) return [];
    return Array.from({ length: total }, (_, index) => index);
  }

  abilityShort(ability: string): string {
    return abilityShortLabel(ability, ability, this.t);
  }

  passiveName(passive: { ref: string; name: string }): string {
    return skillLabel(passive.ref, passive.name, this.t);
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
    if (rounds === 1) return this.locale.t({ key: 'sheet.roundsOne' });
    return this.locale.t({ key: 'sheet.roundsMany', values: { count: rounds } });
  }

  recoveryText(resource: SheetData['resources'][number]): string {
    if (resource.recovery.length === 0) {
      return this.locale.t({ key: 'sheet.manualReset' });
    }
    return resource.recovery
      .map((recovery) => {
        const label = this.locale.t({ key: RECOVERY_LABELS[recovery.event] });
        if (recovery.amount === undefined) {
          return this.locale.t({ key: 'sheet.recoveryAll', values: { label } });
        }
        return this.locale.t({
          key: 'sheet.recoveryAmount',
          values: { label, count: recovery.amount },
        });
      })
      .join(' · ');
  }

  /** The prose that explains a pool: the feature that grants it when the pack
   *  names one, otherwise the feature sharing its name, which is how the SRD
   *  writes Ki, Rage or Channel Divinity. */
  resourceText(resource: SheetData['resources'][number]): string | null {
    const features = this.sheet()?.features ?? [];
    if (resource.featureRef !== null) {
      const owner = features.find((feature) => feature.ref === resource.featureRef);
      if (owner !== undefined) return owner.description;
    }
    const named = features.find((feature) => feature.name === resource.name);
    return named?.description ?? null;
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
    if (effect.remaining === null) {
      return this.locale.t({ key: DURATION_LABELS[effect.durationKind] });
    }
    return `${this.roundsText(effect.remaining)} · ${this.locale.t({
      key: 'sheet.endsAt',
      values: { when: this.locale.t({ key: EXPIRY_LABELS[effect.expiresOn] }) },
    })}`;
  }

  conditionTiming(condition: SheetData['conditions'][number]): string {
    if (condition.remainingRounds === null) {
      return this.locale.t({ key: 'sheet.noDuration' });
    }
    return this.locale.t({
      key: 'sheet.turnsLeft',
      values: { value: this.roundsText(condition.remainingRounds) },
    });
  }

  activationLabel(action: ActionDetail): string {
    return this.activationText(this.activationOf(action));
  }

  /** A passive effect can move a standard action to a better activation; the
   *  row then reads and files itself under the activation the effect names. */
  activationOf(action: ActionDetail): ActionDetail['activation'] {
    const sheet = this.sheet();
    if (sheet === null) return action.activation;
    return activationOf(sheet, action);
  }

  /** The owned effect that overrides this action, with the name the row badges
   *  it with. Null when no effect moves it. */
  actionOverrideFor(
    action: ActionDetail,
  ): { effect: string; activation: SheetEffect['actionOverrides'][number]['activation'] } | null {
    const sheet = this.sheet();
    if (sheet === null) return null;
    return actionOverrideFor(sheet, action);
  }

  private activationText(activation: ActionDetail['activation']): string {
    return this.locale.t({ key: ACTIVATION_LABELS[activation] });
  }

  /** An overridden standard action earns a row even though it only logs: the
   *  player needs the button the effect just granted. */
  setActionFilter(filter: ActionFilter): void {
    this.actionFilter.set(filter);
  }

  sourceLabel(action: ActionDetail): string {
    return this.locale.t({ key: SOURCE_LABELS[action.source] });
  }

  /** The line under the row's name: what the row is, how it is activated, and
   *  how many attacks it grants. */
  actionSubtitle(action: ActionDetail): string {
    const parts = [this.sourceLabel(action), this.activationLabel(action)];
    const override = this.actionOverrideFor(action);
    if (override !== null) parts.push(override.effect);
    if ((action.attacks ?? 1) > 1) {
      parts.push(
        this.locale.t({
          key: 'sheet.attacksPerAction',
          values: { count: action.attacks ?? 1 },
        }),
      );
    }
    return parts.join(' · ');
  }

  /** The row's one roll: its attack when it has one, otherwise the first step
   *  the sheet can roll, so a row never loses its way in. */
  rollPrimary(action: ActionDetail): void {
    const step =
      action.steps.find((entry) => entry.kind === 'attack') ??
      action.steps.find((entry) => entry.kind === 'save' || entry.kind === 'check') ??
      action.steps[0];
    if (step === undefined) return;
    this.rollStep(action, step, this.castLevel(action));
  }

  /** Any step that deals damage, the attack step included: damage is rolled
   *  on its own, never bundled into the attack. */
  damageSteps(action: ActionDetail): ActionStep[] {
    return action.steps.filter((step) => step.damage.length > 0);
  }

  /** The uses left in the pool an action spends: a Rage row prints 2/3, the
   *  way a spell prints its slots. Null when the action spends no pool. */
  actionUses(action: ActionDetail): string | null {
    const resource = this.resourceForAction(action);
    if (resource === null) return null;
    const max = this.resourceMax(resource);
    if (max === null) return null;
    return `${max - resource.spent}/${max}`;
  }

  /** The pool an action spends, when it spends one. A resource row is the
   *  tracker the player presses; its description is the popup behind the name. */
  resourceForAction(action: ActionDetail): SheetData['resources'][number] | null {
    const sheet = this.sheet();
    if (sheet === null) return null;
    return resourceForAction(sheet, action);
  }

  /** One square per use, marked once the pool has spent it: the same reading
   *  as a spell's slot pips, so a resource and a slot are spent the same way. */
  actionUsePips(action: ActionDetail): { index: number; used: boolean }[] {
    const resource = this.resourceForAction(action);
    if (resource === null) return [];
    const max = this.resourceMax(resource) ?? 0;
    if (max <= 0) return [];
    const used = Math.min(max, Math.max(0, resource.spent));
    return Array.from({ length: max }, (_, index) => ({
      index,
      used: index < used,
    }));
  }

  actionUsePipLabel(action: ActionDetail, used: boolean): string {
    const resource = this.resourceForAction(action);
    const name = resource?.name ?? '';
    if (used) {
      return this.locale.t({ key: 'sheet.resource.regainOne', values: { name } });
    }
    return this.locale.t({ key: 'sheet.resource.spendOne', values: { name } });
  }

  /** Pressing an empty pip spends it; a used one gives it back. */
  spendActionUse(action: ActionDetail, index: number): void {
    const resource = this.resourceForAction(action);
    if (resource === null) return;
    if (index < resource.spent) {
      this.spend(resource, -1);
      return;
    }
    this.spend(resource, 1);
  }

  /** A pool has no roll of its own, so its name opens the feature that grants
   *  it instead of a log-only step. */
  showResourceInfo(resource: SheetData['resources'][number]): void {
    this.conditionInfo.set({
      name: resource.name,
      description:
        this.resourceText(resource) ?? this.locale.t({ key: 'sheet.noText' }),
    });
  }

  /** Damage on its own. An attack roll decides whether a hit lands; the dice
   *  come after it, so the two are separate presses and separate entries. */
  rollDamage(action: ActionDetail, step: ActionStep): void {
    const rolled = this.damageRolls(action, step);
    const head = rolled.lines[0];
    if (head === undefined) return;
    const damage = this.withDrain(action, rolled);
    this.showRoll(
      this.rollCard(
        { key: 'sheet.log.actionDamage', values: { action: this.display(action.name) } },
        head.dice,
        head.total,
        damage.lines.slice(1),
      ),
    );
    this.update((current) => ({
      ...current,
      rollLog: this.appendLogs(current.rollLog, damage.entries),
    }));
  }

  /** A draining spell returns half of what it dealt, rounded down. */
  private withDrain(
    action: ActionDetail,
    damage: { entries: CharacterRollLogEntry[]; lines: RollLine[] },
  ): { entries: CharacterRollLogEntry[]; lines: RollLine[] } {
    if (!action.healsHalf) return damage;
    const dealt = damage.lines.reduce((sum, line) => sum + line.total, 0);
    const total = Math.floor(dealt / 2);
    const message: MessageRef = {
      key: 'sheet.log.actionHeal',
      values: { action: this.display(action.name) },
    };
    const entry = { ...this.logMessage(message, 'damage'), total };
    const line: RollLine = {
      label: this.locale.t({ key: 'sheet.spell.regained' }),
      dice: [],
      modifier: 0,
      total,
    };
    return { entries: [...damage.entries, entry], lines: [...damage.lines, line] };
  }

  damageForStep(step: ActionStep): string {
    return step.damage
      .map((damage) => withDamageBonus(damage.dice, step.damageBonus))
      .join(' + ');
  }

  /** The Use button's one entry point: a reaction rolls its rule, an
   *  overridden standard action only logs the activation it gained. */
  useAction(action: ActionDetail): void {
    if (this.isReaction(action)) {
      this.runReaction(action);
      return;
    }
    this.runOverride(action);
  }

  hasUseButton(action: ActionDetail): boolean {
    if (this.isReaction(action)) return true;
    return this.actionOverrideFor(action) !== null;
  }

  useLabel(action: ActionDetail): string {
    if (this.isReaction(action)) return this.reactionLabel(action);
    return this.locale.t({ key: 'sheet.use' });
  }

  /** A reaction row is one button, not a step: the reduction or the reroll is
   *  the whole effect. The sheet logs what the rule produced and never decides
   *  whether the attack hit or what the save's target was. */
  runReaction(action: ActionDetail): void {
    const sheet = this.sheet();
    if (sheet === null) return;
    if (this.restActionUsed(action)) return;
    if (action.reroll === undefined || action.reroll === null) {
      this.resolveReaction(action, 'normal');
      return;
    }
    this.withRollMode({
      kind: 'save',
      label: { key: 'sheet.reaction.reroll' },
      scopes: [],
      ability: null,
      proficient: false,
      run: (mode) => this.resolveReaction(action, mode),
    });
  }

  private resolveReaction(action: ActionDetail, mode: RollMode): void {
    if (this.sheet() === null) return;
    const outcome = this.reactionOutcome(action, this.resourceContext(), mode);
    if (outcome === null) return;
    if (outcome.display !== null) this.showRoll(outcome.display);
    this.update((current) => {
      let next: SheetData = {
        ...current,
        rollLog: this.appendLogs(current.rollLog, outcome.entries),
      };
      for (const cost of action.costs) next = this.applyCost(next, cost);
      return { ...next, actionUses: this.markActionUsed(next.actionUses, action) };
    });
  }

  isReaction(action: ActionDetail): boolean {
    if (action.mitigation !== undefined && action.mitigation !== null) return true;
    return action.reroll !== undefined && action.reroll !== null;
  }

  reactionLabel(action: ActionDetail): string {
    if (action.mitigation !== undefined && action.mitigation !== null) {
      if (action.mitigation.operation === 'half') {
        return this.locale.t({ key: 'sheet.reaction.half' });
      }
      return this.locale.t({ key: 'sheet.reaction.reduce' });
    }
    return this.locale.t({ key: 'sheet.reaction.reroll' });
  }

  /** An overridden standard action has no roll of its own: the log names the
   *  activation the effect gave it. */
  runOverride(action: ActionDetail): void {
    const override = this.actionOverrideFor(action);
    if (override === null) return;
    this.update((sheet) => ({
      ...sheet,
      rollLog: this.appendLogs(sheet.rollLog, [
        this.logMessage(
          {
            key: 'sheet.log.actionOverride',
            values: {
              action: this.display(action.name),
              activation: this.activationText(override.activation),
            },
          },
          'other',
        ),
      ]),
    }));
  }

  private reactionOutcome(
    action: ActionDetail,
    context: ResourceContext,
    mode: RollMode,
  ): { entries: CharacterRollLogEntry[]; display: RollDisplay | null } | null {
    if (action.mitigation !== undefined && action.mitigation !== null) {
      return this.mitigationOutcome(action, action.mitigation, context);
    }
    if (action.reroll !== undefined && action.reroll !== null) {
      return this.rerollOutcome(action, action.reroll, context, mode);
    }
    return null;
  }

  private mitigationOutcome(
    action: ActionDetail,
    mitigation: SheetActionMitigation,
    context: ResourceContext,
  ): { entries: CharacterRollLogEntry[]; display: RollDisplay | null } {
    const actionName = this.display(action.name);
    if (mitigation.operation === 'half') {
      return {
        entries: [
          this.logMessage(
            { key: 'sheet.log.reactionHalf', values: { action: actionName } },
            'other',
          ),
        ],
        display: null,
      };
    }
    const formula = mitigation.dice;
    const roll = formula === null ? null : rollDice(formula);
    const flat = mitigationFlat(mitigation, context);
    const total = (roll?.total ?? 0) + flat;
    const message: MessageRef = {
      key: 'sheet.log.reactionReduce',
      values: { action: actionName, amount: total },
    };
    const detail =
      roll === null
        ? null
        : join(roll.dice.join(', '), flat !== 0 ? this.signed(flat) : '');
    return {
      entries: [
        {
          ...this.logMessage(message, 'other'),
          formula,
          total,
          detail,
        },
      ],
      display: this.rollCard(
        message,
        roll === null
          ? []
          : roll.dice.map((value) => ({ sides: diceSides(formula ?? ''), value })),
        total,
      ),
    };
  }

  private rerollOutcome(
    action: ActionDetail,
    reroll: SheetActionReroll,
    context: ResourceContext,
    mode: RollMode,
  ): { entries: CharacterRollLogEntry[]; display: RollDisplay | null } {
    const bonus = rerollBonus(reroll, context);
    const roll = rollD20(bonus, mode);
    const message: MessageRef = {
      key: 'sheet.log.reactionReroll',
      values: { action: this.display(action.name), bonus: this.signed(bonus) },
    };
    return {
      entries: [
        {
          ...this.logMessage(message, 'save'),
          formula: d20Formula(roll.dice.length),
          total: roll.total,
          detail: join(roll.dice.join(', '), bonus !== 0 ? this.signed(bonus) : ''),
        },
      ],
      display: this.rollCard(
        message,
        d20Dice(roll),
        roll.total,
      ),
    };
  }

  /** The number the row rolls: an attack's bonus, or a save's DC. Effect
   *  bonuses are applied when the dice roll, not in this static figure. */
  hitLabel(action: ActionDetail): string | null {
    const character = this.character();
    const effects = this.sheet()?.effects ?? [];
    const attack = action.steps.find((step) => step.kind === 'attack');
    if (attack !== undefined && character !== null) {
      return this.signed(this.attackModifier(character, attack, effects));
    }
    const save = action.steps.find(
      (step) => (step.kind === 'save' || step.kind === 'check') && step.dc !== null,
    );
    if (save === undefined || save.dc === null) return null;
    if (save.ability === null) return String(save.dc);
    return this.locale.t({
      key: 'sheet.dcWithAbility',
      values: { dc: save.dc, ability: save.ability },
    });
  }

  /** Feet as the weapon prints them, or the spell's own words. */
  rangeLabel(action: ActionDetail): string {
    if (action.rangeText !== undefined && action.rangeText !== null && action.rangeText !== '') {
      return action.rangeText;
    }
    const range = action.range ?? null;
    if (range === null) return '—';
    if (range.long === null) {
      return this.locale.t({ key: 'sheet.rangeFeet', values: { value: range.normal } });
    }
    return this.locale.t({
      key: 'sheet.rangePair',
      values: { normal: range.normal, long: range.long },
    });
  }

  /** The damage each step deals, as the DMG column prints it. */
  damageLines(action: ActionDetail): string[] {
    return action.steps
      .filter((step) => step.damage.length > 0)
      .map((step) => this.damageForStep(step));
  }

  /** The derived cast for a spell row, found by the same key `deriveActions`
   *  builds. A pack that authored the cast as an explicit action is found by
   *  its owner instead. */
  spellActionFor(spell: SheetSpellContent): ActionDetail | null {
    const sheet = this.sheet();
    if (sheet === null) return null;
    return spellActionFor(sheet, spell);
  }

  display(value: DisplayText): string {
    return value
      .map((part) => (part.kind === 'text' ? part.text : this.locale.t(part.message)))
      .join(' ');
  }

  /** A standard action's name opens its rule text; the sentence lives on the
   *  action's note, or on the note step that makes it a mention. */
  showActionInfo(action: ActionDetail): void {
    const step = action.steps.find((entry) => entry.kind === 'note');
    let description = '';
    if (action.note !== null) {
      description = this.display(action.note);
    } else if (step !== undefined) {
      description = this.display(step.label);
    }
    this.conditionInfo.set({ name: this.display(action.name), description });
  }

  setSpellFilter(level: number | null): void {
    this.spellFilter.set(level);
  }

  spellLevelChip(level: number): string {
    return String(level);
  }

  spellGroupLabel(level: number): string {
    return spellGroupLabel(level, this.t);
  }

  /** The row's one cast: an attack roll when the spell has one, otherwise the
   *  effect or damage it produces. Every effect step it declares starts in the
   *  same press, so a concentration spell that also deals damage still opens
   *  its window. The slot cost rides the primary step and is spent once. */
  castSpell(spell: SheetSpellContent, level: number, after?: () => void): void {
    const action = this.spellActionFor(spell);
    if (action === null) return;
    const cast = level > spell.level ? spellCastAt(action, level) : action;
    const step =
      cast.steps.find((entry) => entry.kind === 'attack') ??
      cast.steps.find((entry) => entry.damage.length > 0) ??
      cast.steps.find((entry) => entry.kind === 'heal') ??
      cast.steps.find((entry) => entry.kind === 'apply_effect') ??
      cast.steps[0];
    if (step === undefined) return;
    const effects = cast.steps.filter(
      (entry) => entry.kind === 'apply_effect' && entry !== step,
    );
    this.rollStep(cast, step, level, effects, after);
  }

  /** The damage half of a spell, rolled from its EFFECT cell. */
  rollSpellDamage(spell: SheetSpellContent, level: number): void {
    const action = this.spellCastAction(spell);
    if (action === null) return;
    const cast = level > spell.level ? spellCastAt(action, level) : action;
    const step = cast.steps.find((entry) => entry.damage.length > 0);
    if (step === undefined) return;
    this.rollDamage(cast, step);
  }

  /** The number the spell forces: its attack bonus when it attacks, otherwise
   *  the caster's save DC, because a save spell's DC is the class's, not the
   *  step's. */
  spellHit(spell: SheetSpellContent): string | null {
    const action = this.spellActionFor(spell);
    if (action !== null) {
      const hit = this.hitLabel(action);
      if (hit !== null) return hit;
    }
    if (spell.attack !== null) return this.signed(spell.attack.bonus);
    if (spell.save === null) return null;
    if ((this.derived()?.spellcasting.length ?? 0) === 0) return null;
    return this.spellSaveText(spell, spell.save.ability);
  }

  /** The spell's attack or save, rolled from its HIT cell. */
  rollSpellHit(spell: SheetSpellContent): void {
    const action = this.spellActionFor(spell);
    if (action === null) return;
    this.rollPrimary(action);
  }

  /** The dice a spell rolls, at the level the row was printed for. */
  spellDamageText(spell: SheetSpellContent, level: number): string {
    const action = this.spellCastAction(spell);
    if (action === null) return '';
    const cast = level > spell.level ? spellCastAt(action, level) : action;
    const text = this.damageLines(cast).join(' + ');
    const type = this.selectedDamageTypeFor(action);
    return type === null ? text : `${text} (${type})`;
  }

  spellHasDamage(spell: SheetSpellContent, level: number): boolean {
    const action = this.spellCastAction(spell);
    if (action === null) return false;
    const cast = level > spell.level ? spellCastAt(action, level) : action;
    return cast.steps.some((step) => step.damage.length > 0);
  }

  /** The dice a spell deals apart from its cast, such as on passing through a
   *  wall; null when it has none. */
  separateDamageText(spell: SheetSpellContent, level: number): string | null {
    const step = this.separateStepAt(spell, level)?.step;
    if (step === undefined) return null;
    const dice = this.damageForStep(step);
    if (step.ability === null) return dice;
    // The DC and its ability wrap together on a narrow column.
    const save = this.spellSaveText(spell, step.ability).replace(' ', '\u00a0');
    return `${dice} · ${save}`;
  }

  /** "14 CON", or the ability alone when no class sets a DC. */
  private spellSaveText(spell: SheetSpellContent, ability: AbilityCode): string {
    const short = this.abilityShort(ability);
    const casting = this.derived()?.spellcasting.find((row) => row.class === spell.classRef);
    const dc = casting?.saveDc ?? this.derived()?.spellcasting[0]?.saveDc;
    if (dc === undefined) return short;
    return this.locale.t({ key: 'sheet.dcWithAbility', values: { dc, ability: short } });
  }

  rollSeparateDamage(spell: SheetSpellContent, level: number): void {
    const found = this.separateStepAt(spell, level);
    if (found === null) return;
    this.rollDamage(found.cast, found.step);
  }

  private separateStepAt(
    spell: SheetSpellContent,
    level: number,
  ): { cast: ActionDetail; step: ActionStep } | null {
    const action = this.spellCastAction(spell);
    if (action === null) return null;
    const cast = level > spell.level ? spellCastAt(action, level) : action;
    const step = cast.separateDamage;
    if (step === undefined) return null;
    return { cast, step };
  }

  /** The healing a spell rolls, labelled for its row; null when it has none. */
  spellHealText(spell: SheetSpellContent, level: number): string | null {
    const found = this.healStepAt(spell, level);
    if (found === null) return null;
    const dice = withDamageBonus(found.step.dice ?? '', found.step.damageBonus);
    if (found.step.temporary) {
      return this.locale.t({ key: 'sheet.spell.tempHp', values: { dice } });
    }
    return this.locale.t({ key: 'sheet.spell.healing', values: { dice } });
  }

  rollSpellHeal(spell: SheetSpellContent, level: number): void {
    const found = this.healStepAt(spell, level);
    if (found === null) return;
    // The row rolls again without casting, so nothing is spent.
    this.askTarget({ action: { ...found.cast, costs: [] }, step: found.step, effects: [] });
  }

  private healStepAt(
    spell: SheetSpellContent,
    level: number,
  ): { cast: ActionDetail; step: ActionStep } | null {
    const action = this.spellCastAction(spell);
    if (action === null) return null;
    const cast = level > spell.level ? spellCastAt(action, level) : action;
    const step = cast.steps.find((entry) => entry.kind === 'heal');
    if (step === undefined) return null;
    return { cast, step };
  }

  spellTime(spell: SheetSpellContent): string {
    return spell.castingTime;
  }

  spellRange(spell: SheetSpellContent): string {
    return spell.range;
  }

  spellNotes(spell: SheetSpellContent): string {
    return join(spell.duration, spell.components);
  }

  /** A spell's free-cast uses, when its action spends a resource. The count is
   *  a tracker: casting at zero is still allowed. */
  spellUses(spell: SheetSpellContent): string | null {
    const action = this.spellActionFor(spell);
    if (action === null) return null;
    return this.actionUses(action);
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

  spellSource(spell: SheetSpellContent): string {
    if (spell.granted) return this.locale.t({ key: 'sheet.group.granted' });
    const className = this.sheet()?.classes.find(
      (entry) => entry.ref === spell.classRef,
    )?.name;
    if (className === undefined) return this.locale.t({ key: 'sheet.noClass' });
    return className;
  }

  spellRowKey(spell: SheetSpellContent): string {
    return spellRowKey(spell);
  }

  /** The slot levels the character actually has at or above the spell's own
   *  level. Pact Magic has one slot level, not every level down to the base. */
  slotLevels(action: ActionDetail): number[] {
    const sheet = this.sheet();
    if (sheet === null) return [];
    return slotLevels(sheet, action);
  }

  castLevel(action: ActionDetail): number | null {
    if (action.source !== 'spell' || action.slotLevel === undefined) return null;
    const chosen = this.castLevels()[action.ref];
    if (chosen !== undefined) return chosen;
    const levels = this.slotLevels(action);
    return levels[0] ?? action.slotLevel;
  }

  setCastLevel(action: ActionDetail, value: string): void {
    const level = Number(value);
    if (!Number.isInteger(level) || level < 0) return;
    this.castLevels.update((levels) => ({ ...levels, [action.ref]: level }));
  }

  /** The Metamagic options the character knows, for a spell's cast picker. */
  metamagicsFor(spell: SheetSpellContent): SheetMetamagicContent[] {
    return this.spellActionFor(spell)?.metamagics ?? [];
  }

  openMetamagicCast(spell: SheetSpellContent, level: number): void {
    const first = this.metamagicsFor(spell)[0];
    if (first === undefined) return;
    this.metamagicCast.set({ spell, level, ref: first.ref, explain: false });
  }

  closeMetamagicCast(): void {
    this.metamagicCast.set(null);
  }

  /** Pick an option and open its explanation; pressing the same name closes it. */
  chooseMetamagic(ref: string): void {
    this.metamagicCast.update((current) => {
      if (current === null) return current;
      if (current.ref === ref) return { ...current, explain: !current.explain };
      return { ...current, ref, explain: true };
    });
  }

  pickedMetamagic(): SheetMetamagicContent | null {
    const picker = this.metamagicCast();
    if (picker === null) return null;
    return this.metamagicsFor(picker.spell).find((option) => option.ref === picker.ref) ?? null;
  }

  metamagicSections(option: SheetMetamagicContent): ProseSection[] {
    return proseSections(option.description);
  }

  /** Cast the spell from its own data, then record the option's use. The
   *  option never changes the spell: the points are the only system effect. */
  castChosenMetamagic(): void {
    const picker = this.metamagicCast();
    if (picker === null) return;
    const option = this.pickedMetamagic();
    if (option === null) return;
    this.castSpell(picker.spell, picker.level, () => this.spendMetamagic(option));
    this.closeMetamagicCast();
  }

  private spendMetamagic(option: SheetMetamagicContent): void {
    const entry = this.logMessage(
      { key: 'sheet.log.metamagic', values: { name: option.name, cost: option.cost } },
      'other',
    );
    this.update((sheet) => {
      const next =
        option.resource === null
          ? sheet
          : adjustResource(sheet, option.resource, option.cost);
      return { ...next, rollLog: this.appendLogs(next.rollLog, [entry]) };
    });
  }

  /** The types the spell itself lets the caster pick at cast time. */
  damageTypesFor(spell: SheetSpellContent): string[] {
    return spell.damageTypeChoices ?? [];
  }

  selectedDamageType(spell: SheetSpellContent): string {
    const action = this.spellActionFor(spell);
    if (action === null) return '';
    return this.selectedDamageTypeFor(action) ?? '';
  }

  setDamageType(spell: SheetSpellContent, type: string): void {
    const action = this.spellActionFor(spell);
    if (action === null) return;
    this.castDamageTypes.update((current) => ({ ...current, [action.ref]: type }));
  }

  private selectedDamageTypeFor(action: ActionDetail): string | null {
    return this.castDamageTypes()[action.ref] ?? null;
  }

  private withDamageType(action: ActionDetail, type: string | null): ActionDetail {
    if (type === null) return action;
    return {
      ...action,
      steps: action.steps.map((step) => ({
        ...step,
        damage: step.damage.map((damage) => ({
          ...damage,
          type: type as typeof damage.type,
        })),
      })),
    };
  }

  /** The spell's action with its own chosen damage type applied, before any
   *  slot cost: the row's damage reads the same choice. */
  private spellCastAction(spell: SheetSpellContent): ActionDetail | null {
    const action = this.spellActionFor(spell);
    if (action === null) return null;
    return this.withDamageType(action, this.selectedDamageTypeFor(action));
  }

  /** A short sentence a player can read at the table. */
  effectSummary(effect: SheetEffect): string {
    const parts: string[] = [];
    for (const speed of effect.speeds) {
      if (speed.kind === 'walk' && speed.delta === 0) continue;
      parts.push(this.speedEffectText(speed));
    }
    for (const sense of effect.senses) {
      parts.push(
        this.locale.t({
          key: 'sheet.effect.sense',
          values: {
            kind: this.locale.t({ key: SENSE_LABELS[sense.kind] }),
            range: sense.rangeFeet,
          },
        }),
      );
    }
    for (const modifier of effect.abilityModifiers) {
      if (modifier.amount === 0) continue;
      parts.push(
        this.locale.t({
          key: 'sheet.effect.abilityModifier',
          values: {
            ability: this.locale.t({ key: ABILITY_NAMES[modifier.ability] }),
            amount: this.signed(modifier.amount),
          },
        }),
      );
    }
    for (const roll of effect.rollModifiers) {
      parts.push(this.rollText(roll));
    }
    if (effect.critThreshold !== null) {
      parts.push(
        this.locale.t({
          key: 'sheet.effect.critical',
          values: { threshold: effect.critThreshold },
        }),
      );
    }
    if (effect.weaponProperties.length > 0) {
      parts.push(
        this.locale.t({
          key: 'sheet.effect.weaponProperties',
          values: {
            list: effect.weaponProperties
              .map((code) => weaponPropertyLabel(code, this.t))
              .join(', '),
          },
        }),
      );
    }
    for (const modifier of effect.conditionModifiers) {
      parts.push(
        this.locale.t({
          key: 'sheet.effect.condition',
          values: {
            relation: this.locale.t({ key: RELATION_LABELS[modifier.relation] }),
            condition: this.conditionName(modifier.condition),
          },
        }),
      );
    }
    for (const modifier of effect.damageModifiers) {
      parts.push(
        this.locale.t({
          key: 'sheet.effect.damageModifier',
          values: {
            relation: this.locale.t({ key: RELATION_LABELS[modifier.relation] }),
            type: damageLabel(modifier.damageType, this.t),
          },
        }),
      );
    }
    if (effect.saveProficiencies.length > 0) {
      parts.push(
        this.locale.t({
          key: 'sheet.effect.saveProficiency',
          values: {
            list: effect.saveProficiencies
              .map((ability) => this.locale.t({ key: ABILITY_NAMES[ability] }))
              .join(', '),
          },
        }),
      );
    }
    if (effect.extraActions === 1) {
      parts.push(this.locale.t({ key: 'sheet.effect.extraActionOne' }));
    } else if (effect.extraActions > 1) {
      parts.push(
        this.locale.t({
          key: 'sheet.effect.extraActions',
          values: { amount: effect.extraActions },
        }),
      );
    }
    if (effect.recharge !== null) {
      parts.push(
        this.locale.t({
          key: 'sheet.effect.recharge',
          values: {
            max: effect.recharge.max,
            interval: this.locale.t({ key: INTERVAL_LABELS[effect.recharge.interval] }),
          },
        }),
      );
    }
    if (parts.length === 0) return this.locale.t({ key: 'sheet.noNumericEffect' });
    return parts.join(' · ');
  }

  /** A set speed reads as the mode it names: a delta for walk, and "equal to
   *  your Speed" for the modes Roving and Dragon Wings add. */
  private speedEffectText(speed: SheetEffect['speeds'][number]): string {
    const kind = this.locale.t({ key: SPEED_LABELS[speed.kind] });
    if (speed.kind === 'walk') {
      return this.locale.t({
        key: 'sheet.effect.speed',
        values: { amount: this.signed(speed.delta) },
      });
    }
    if (speed.delta === 0) {
      return this.locale.t({ key: 'sheet.effect.speedEqual', values: { kind } });
    }
    return this.locale.t({
      key: 'sheet.effect.speedKind',
      values: { kind, amount: this.signed(speed.delta) },
    });
  }

  /** The numbers an open window contributes, read from the effect it names. */
  activeEffectSummary(effect: ActiveEffect): string {
    if (effect.effect === null) return '';
    const content = this.sheet()?.effects.find((entry) => entry.ref === effect.effect);
    if (content === undefined) return '';
    return this.effectSummary(content);
  }

  private rollText(roll: SheetEffectRollModifier): string {
    const label = this.locale.t({ key: SCOPE_LABELS[roll.scope] });
    if (roll.kind === 'flat') return `${label} ${this.signed(roll.amount)}`;
    if (roll.kind === 'dice') {
      return `${label} ${roll.dice ?? this.locale.t({ key: 'sheet.rollKind.dice' })}`;
    }
    return `${label} ${this.locale.t({ key: ROLL_KIND_LABELS[roll.kind] })}`;
  }

  goldText(cp: number): string {
    const gp = Math.floor(cp / 100);
    const sp = Math.floor((cp % 100) / 10);
    const copper = cp % 10;
    const parts: string[] = [];
    if (gp > 0) parts.push(this.locale.t({ key: 'sheet.coins.gp', values: { count: gp } }));
    if (sp > 0) parts.push(this.locale.t({ key: 'sheet.coins.sp', values: { count: sp } }));
    if (copper > 0) {
      parts.push(this.locale.t({ key: 'sheet.coins.cp', values: { count: copper } }));
    }
    if (parts.length === 0) return this.locale.t({ key: 'sheet.coins.none' });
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
    if (step.kind === 'spend') return this.resourceStepLabel('sheet.step.spend', step);
    if (step.kind === 'regain') return this.resourceStepLabel('sheet.step.regain', step);
    return STEP_LABELS[step.kind](
      step,
      (message) => this.locale.t(message),
      (value) => this.display(value),
    );
  }

  /** Writes an item the player typed and carries one of it. The content row is
   *  added from the same mapping the read path uses, so the row renders now and
   *  a reload produces the same thing. */
  protected async newItem(): Promise<void> {
    const options = await this.homebrew.itemFormOptions();
    const ref = this.dialog.open<HomebrewItemForm, ItemFormOptions, CreatedItem>(
      HomebrewItemForm,
      { data: options, width: '44rem', maxWidth: '95vw' },
    );
    const created = await firstValueFrom(ref.afterClosed());
    if (created === undefined || created === null) return;
    this.update((sheet) => {
      if (sheet.character.items.some((entry) => entry.item === created.ref)) return sheet;
      return {
        ...sheet,
        items: [...sheet.items, customItemContent(created.ref, created.input)],
        character: {
          ...sheet.character,
          items: [
            ...sheet.character.items,
            { item: created.ref, quantity: 1, equipped: false, attuned: false },
          ],
        },
      };
    });
  }

  slotLabel(slot: { pool: 'spellcasting' | 'pact'; level: number }): string {
    if (slot.pool === 'pact') return this.locale.t({ key: 'sheet.pactMagic' });
    return this.locale.t({ key: 'sheet.slotLevelText', values: { level: slot.level } });
  }

  logTime(entry: CharacterRollLogEntry): string {
    const date = new Date(entry.createdAt);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  /** Clearing is authoritative: the empty list is saved over the stored rows. */
  clearLog(): void {
    this.update((sheet) => ({ ...sheet, rollLog: [] }));
  }

  /** A stored message wins; a row written before 027, or one whose key this
   *  build no longer has, shows the words it was written with. */
  logLabel(entry: CharacterRollLogEntry): string {
    if (entry.messageKey === null) return entry.label;
    return this.locale.tStored(entry.messageKey, entry.values) ?? entry.label;
  }

  private resourceStepLabel(verb: MessageKey, step: ActionStep): string {
    const name = this.resourceName(step.resource);
    let amount = '';
    if (step.amount !== null) amount = `${step.amount} `;
    const label = this.locale.t({ key: verb });
    if (name === null) return `${label} ${amount}`.trim();
    return `${label} ${amount}${name}`;
  }

  private resourceName(ref: string | null): string | null {
    if (ref === null) return null;
    const resource = this.sheet()?.resources.find((entry) => entry.ref === ref);
    if (resource !== undefined) return resource.name;
    return shortRef(ref);
  }

  constructor() {
    watch(() => this.rollConfirm()?.nativeElement.focus());
    watch(() => this.targetConfirm()?.nativeElement.focus());
  }

  ngOnInit(): void {
    void this.advantage.load();
    // The field initialiser already read the first value; only later
    // navigations (back, forward, a link) need to move the signal.
    this.route.queryParamMap.pipe(skip(1)).subscribe((params) => {
      this.activeView.set(viewOf(params.get('view')));
    });
    this.logClockTimer = setInterval(() => this.logClock.set(Date.now()), 60_000);
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      const sheet = await this.characters.loadSheet(this.uuid());
      if (sheet === null) {
        this.problems.set([
          this.locale.t({ key: 'sheet.noCharacter', values: { uuid: this.uuid() } }),
        ]);
        return;
      }
      const repaired = this.withConcentrationDuration(sheet);
      this.sheet.set(repaired);
      if (repaired !== sheet) this.scheduleSave(repaired);
    } catch (error) {
      this.problems.set([
        messageOf(error, this.locale.t({ key: 'error.saveSheet' })),
      ]);
    }
  }

  // ---- uses and slots ----

  readonly slotRows = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return [];
    return slotRows(sheet);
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
    this.update((sheet) => spendUse(sheet, use.effect, amount));
  }

  spendSlot(row: { pool: 'spellcasting' | 'pact'; level: number }, amount: number): void {
    this.update((sheet) => spendSlot(sheet, row.pool, row.level, amount));
  }

  // ---- resources ----
  resourceMax(resource: SheetData['resources'][number]): number | null {
    const sheet = this.sheet();
    if (sheet === null) return null;
    return sheetResourceMax(sheet, resource);
  }

  resourceRemaining(resource: SheetData['resources'][number]): string {
    const max = this.resourceMax(resource);
    if (max === null) {
      return this.locale.t({
        key: 'sheet.resource.spent',
        values: { spent: resource.spent },
      });
    }
    return `${max - resource.spent}/${max}`;
  }

  spend(resource: SheetData['resources'][number], amount: number): void {
    this.update((sheet) => spend(sheet, resource.ref, amount));
  }

  regain(resource: SheetData['resources'][number], amount: number): void {
    this.update((sheet) => regain(sheet, resource.ref, amount));
  }

  setResourceMax(resource: SheetData['resources'][number], value: string): void {
    const maxOverride = optionalNumber(value);
    this.update((sheet) => setResourceMax(sheet, resource.ref, maxOverride));
  }

  // ---- turn and rest ----

  /** A fight that ended outside the app leaves the counter where it stopped;
   *  this starts it again without touching anything else. */
  resetTurns(): void {
    this.update((sheet) => ({
      ...sheet,
      combat: { ...sheet.combat, round: 0, turn: 0 },
    }));
  }

  /** One boundary, one button: ending the turn starts the next, so both
   *  expiry kinds tick in the same press. There is no party list to advance,
   *  so the counter is the player's own turn number. */
  endTurn(): void {
    this.usedTurn.set(new Set());
    this.update((sheet) => {
      const ended = tickEffects(sheet.activeEffects, 'turn_end');
      const started = tickEffects(ended.remaining, 'turn_start');
      const expired = [...ended.expired, ...started.expired];
      const expiredConditions = tickConditions(sheet.conditions);
      const endedConcentration = this.endsConcentration(expired, sheet);
      return {
        ...sheet,
        activeEffects: started.remaining,
        concentration: endedConcentration
          ? null
          : this.tickedConcentration(sheet, started.remaining),
        conditions: expiredConditions.remaining,
        combat: nextTurn(sheet.combat),
        rollLog: this.appendLogs(sheet.rollLog, [
          ...expired.map((effect) =>
            this.logMessage({ key: 'sheet.log.ended', values: { name: effect.name } }, 'other'),
          ),
          ...expiredConditions.expired.map((condition) =>
            this.logMessage(
              { key: 'sheet.log.ended', values: { name: this.conditionName(condition.condition) } },
              'other',
            ),
          ),
        ]),
      };
    });
  }

  /** The card's "left" is the effect's remaining count, which the turn tick
   *  decrements; the state and the effect cannot drift apart, and a state with
   *  no effect row still counts itself down. */
  private tickedConcentration(sheet: SheetData, effects: readonly ActiveEffect[]): SheetData['concentration'] {
    const concentration = sheet.concentration;
    if (concentration === null) return null;
    const effect = effects.find(
      (entry) => entry.concentration && entry.name === concentration.name,
    );
    if (effect !== undefined) return { ...concentration, remaining: effect.remaining };
    if (concentration.remaining === null) return concentration;
    const remaining = concentration.remaining - 1;
    if (remaining <= 0) return null;
    return { ...concentration, remaining };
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

  // ---- rests ----

  openShortRest(): void {
    this.hitDice.set(0);
    this.restPrompt.set('short');
  }

  openLongRest(): void {
    this.restPrompt.set('long');
  }

  cancelRest(): void {
    this.restPrompt.set(null);
  }

  setHitDice(value: string): void {
    const amount = Number(value);
    if (!Number.isFinite(amount)) return;
    this.hitDice.set(Math.max(0, Math.min(this.maxHitDice(), Math.floor(amount))));
  }

  /** The player named the dice before the rest; the rest still recovers every
   *  resource a short rest recovers, and the dice heal on top of that. */
  confirmShortRest(): void {
    const count = Math.max(0, Math.min(this.maxHitDice(), this.hitDice()));
    this.restPrompt.set(null);
    this.shortRest();
    if (count > 0) this.spendHitDice(count);
    this.notice.set(
      this.locale.t({ key: 'sheet.rest.shortDone', values: { count } }),
    );
  }

  confirmLongRest(): void {
    this.restPrompt.set(null);
    this.longRest();
    this.notice.set(this.locale.t({ key: 'sheet.rest.longDone' }));
  }

  /** A hit die heals its roll plus CON, never below zero. */
  private spendHitDice(count: number): void {
    const sides = this.hitDieSize();
    const constitution = this.conModifier();
    const dice: RollDie[] = [];
    let healed = 0;
    for (let index = 0; index < count; index += 1) {
      const value = randomFace(sides, Math.random);
      dice.push({ sides, value });
      healed += Math.max(0, value + constitution);
    }
    this.showRoll(this.rollCard({ key: 'sheet.log.hitDice', values: { count } }, dice, healed));
    this.update((sheet) => ({
      ...sheet,
      character: {
        ...sheet.character,
        hp: {
          ...sheet.character.hp,
          current: Math.min(sheet.character.hp.max, sheet.character.hp.current + healed),
        },
      },
      rollLog: this.appendLogs(sheet.rollLog, [
        this.logMessage({ key: 'sheet.log.hitDice', values: { count } }, 'other'),
      ]),
    }));
  }

  shortRest(): void {
    this.usedTurn.set(new Set());
    this.usedRest.set(new Set());
    this.update((sheet) => {
      const context = this.resourceContext();
      return {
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
          spent: recovered(resource, 'short_rest', context),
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
      };
    });
  }

  longRest(): void {
    this.usedTurn.set(new Set());
    this.usedRest.set(new Set());
    this.update((sheet) => {
      const context = this.resourceContext();
      return {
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
          spent: recovered(resource, 'long_rest', context),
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
        combat: withDeathSaves(sheet.combat, resetDeathSaves()),
        activeEffects: withoutConcentration(
          sheet.activeEffects.filter(
            (effect) =>
              effect.durationKind !== 'until_rest' && effect.durationKind !== 'rounds',
          ),
          sheet.concentration,
        ),
        rollLog: this.appendLogs(sheet.rollLog, [
          this.logMessage({ key: 'sheet.log.longRest' }, 'other'),
        ]),
      };
    });
  }

  /** The numbers a recovery term needs, from the same sheet the pools use. */
  private resourceContext(): ResourceContext {
    const sheet = this.sheet();
    if (sheet === null) {
      return {
        classLevel: () => 0,
        characterLevel: 0,
        abilityModifier: () => 0,
        proficiencyBonus: 0,
      };
    }
    return resourceContext(sheet);
  }

  /** The features a rest can run. */
  restActions(trigger: RestTrigger): ActionDetail[] {
    return this.sheet()?.actions.filter((action) => action.trigger === trigger) ?? [];
  }

  restActionUsed(action: ActionDetail): boolean {
    const sheet = this.sheet();
    if (sheet === null || action.oncePer === null || action.oncePer === undefined) return false;
    const use = sheet.actionUses.find((entry) => entry.action === action.ref);
    if (use === undefined) return false;
    if (action.oncePer === 'short_rest') {
      return use.shortRestGeneration >= sheet.character.rests.short;
    }
    return use.longRestGeneration >= sheet.character.rests.long;
  }

  /** A rest feature that restores points or slots. It never rolls; the player
   *  presses it from the rest card and the counters move. */
  runRestAction(action: ActionDetail): void {
    if (this.restActionUsed(action)) return;
    this.update((sheet) => {
      const context = this.resourceContext();
      let next = sheet;
      for (const step of action.steps) {
        if (step.kind === 'regain' && step.resource !== null) {
          next = adjustResource(next, step.resource, -stepAmount(step, context));
        }
        if (step.kind === 'spend' && step.resource !== null) {
          next = adjustResource(next, step.resource, step.amount ?? 1);
        }
      }
      if (action.slotRestore !== null && action.slotRestore !== undefined) {
        next = this.restoreSlots(next, action.slotRestore);
      }
      return { ...next, actionUses: this.markActionUsed(next.actionUses, action) };
    });
  }

  private markActionUsed(
    uses: readonly CharacterActionUse[],
    action: ActionDetail,
  ): CharacterActionUse[] {
    const sheet = this.sheet();
    if (sheet === null || action.oncePer === null || action.oncePer === undefined) {
      return [...uses];
    }
    const existing = uses.find((entry) => entry.action === action.ref);
    const next: CharacterActionUse = {
      action: action.ref,
      shortRestGeneration: existing?.shortRestGeneration ?? 0,
      longRestGeneration: existing?.longRestGeneration ?? 0,
    };
    if (action.oncePer === 'short_rest') {
      next.shortRestGeneration = sheet.character.rests.short;
    } else {
      next.longRestGeneration = sheet.character.rests.long;
    }
    return [...uses.filter((entry) => entry.action !== action.ref), next];
  }

  /** Restores the highest slots the budget allows. The pips stay editable, so
   *  a player who wanted a lower slot can move it back. */
  private restoreSlots(sheet: SheetData, restore: SheetSlotRestore): SheetData {
    const context = this.resourceContext();
    const maxima = sheet.spellSlotMax.filter((entry) => entry.pool === restore.pool);
    let budget = slotBudget(restore, maxima, context);
    const spends = sheet.spellSlots.map((entry) => ({ ...entry }));
    const levels = maxima
      .map((entry) => entry.level)
      .filter((level) => restore.maxSlotLevel === null || level <= restore.maxSlotLevel)
      .sort((left, right) => right - left);
    for (const level of levels) {
      const row = spends.find(
        (entry) => entry.pool === restore.pool && entry.slotLevel === level,
      );
      if (row === undefined) continue;
      const count = Math.min(row.spent, Math.floor(budget / level));
      if (count <= 0) continue;
      budget -= count * level;
      row.spent = Math.max(0, row.spent - count);
    }
    return { ...sheet, spellSlots: spends };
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
          : [
              this.logMessage(
                {
                  key: 'sheet.log.endedConcentration',
                  values: { name: sheet.concentration.name },
                },
                'other',
              ),
            ],
      ),
    }));
  }

  /** A concentration saved with no round count can never be ended by the turn
   *  counter. Give it the count stored for the spell, or the one its prose
   *  prints when the backfill has not reached the row yet. */
  private withConcentrationDuration(sheet: SheetData): SheetData {
    const concentration = sheet.concentration;
    if (concentration === null) return sheet;
    if (concentration.remaining !== null) return sheet;
    if (concentration.spell === null) return sheet;
    const spell = sheet.spells.find((entry) => entry.ref === concentration.spell);
    if (spell === undefined) return sheet;
    const rounds = spell.durationRounds ?? durationRoundsFromProse(spell.duration);
    if (rounds === null) return sheet;
    const duration = durationFromRounds(rounds);
    return {
      ...sheet,
      concentration: {
        ...concentration,
        durationKind: duration.kind,
        remaining: rounds,
      },
      activeEffects: sheet.activeEffects.map((effect) => {
        if (!effect.concentration || effect.name !== concentration.name) {
          return effect;
        }
        return {
          ...effect,
          durationKind: duration.kind,
          durationAmount: duration.amount ?? null,
          remaining: rounds,
        };
      }),
    };
  }

  // ---- hit points ----

  setDamage(value: string): void {
    const amount = Number(value);
    if (Number.isFinite(amount) && amount >= 0) this.damageAmount.set(Math.floor(amount));
  }

  takeDamage(): void {
    const amount = this.damageAmount();
    if (amount <= 0) return;
    if (this.sheet()?.concentration != null) {
      this.pendingConcentrationSave.set({ dc: concentrationSaveDc(amount), amount });
    }
    this.update((sheet) => applyDamage(sheet, amount, this.t, Date.now));
  }

  /** The player rolls the save; a failure drops the concentration and the
   *  effect that carried it. */
  rollConcentrationSave(): void {
    const character = this.character();
    const sheet = this.sheet();
    const waiting = this.pendingConcentrationSave();
    if (waiting === null || character === null || sheet === null) return;
    this.withRollMode({
      kind: 'concentration_save',
      label: { key: 'sheet.log.concentrationSave', values: { dc: waiting.dc } },
      scopes: ['save'],
      ability: 'CON',
      proficient: this.saveProficient(character, 'CON', liveEffects(sheet)),
      run: (mode) => this.resolveConcentrationSave(mode),
    });
  }

  private resolveConcentrationSave(mode: RollMode): void {
    const pending = this.pendingConcentrationSave();
    const sheet = this.sheet();
    if (pending === null || sheet === null) return;
    this.pendingConcentrationSave.set(null);
    const character = sheet.character;
    const ability: AbilityCode = 'CON';
    const effects = liveEffects(sheet);
    const proficient = this.saveProficient(character, ability, effects);
    const bonus = this.rollBonus(
      effects,
      ['save'],
      ability,
      this.rollContext(character, effects, proficient),
    );
    const modifier = this.saveModifier(character, ability, effects) + bonus.modifier;
    const roll = rollD20(modifier, mode);
    const failed = roll.total < pending.dc;
    this.showRoll(
      this.rollCard(
        { key: 'sheet.log.concentrationSave', values: { dc: pending.dc } },
        d20Dice(roll),
        roll.total,
      ),
    );
    this.update((current) => {
      const concentration = current.concentration;
      return {
        ...current,
        concentration: failed ? null : concentration,
        activeEffects:
          failed && concentration !== null
            ? withoutConcentration(current.activeEffects, concentration)
            : current.activeEffects,
        rollLog: this.appendLogs(current.rollLog, [
          {
            ...this.logMessage(
              { key: 'sheet.log.concentrationSave', values: { dc: pending.dc } },
              'save',
            ),
            formula: d20Formula(roll.dice.length),
            total: roll.total,
            detailKey: failed
              ? 'sheet.log.concentrationFailed'
              : 'sheet.log.concentrationPassed',
          },
          ...(failed && concentration !== null
            ? [
                this.logMessage(
                  {
                    key: 'sheet.log.concentrationBroken',
                    values: { name: concentration.name },
                  },
                  'other',
                ),
              ]
            : []),
        ]),
      };
    });
  }

  dismissConcentrationSave(): void {
    this.pendingConcentrationSave.set(null);
  }

  heal(): void {
    const amount = this.damageAmount();
    if (amount <= 0) return;
    this.update((sheet) => withHealing(sheet, amount));
  }

  /** Temporary hit points do not stack: the player sets the pool, the sheet
   *  does not add a second one. */
  setTempHp(value: string): void {
    const temp = optionalNumber(value);
    if (temp === null) return;
    this.update((sheet) => setTempHp(sheet, temp));
  }

  // ---- death saves ----

  /** The d20, the DC and the two capstones are rules, so they live in
   *  `combat.ts`; the component only writes the result and the log entry. */
  rollDeathSave(): void {
    if (this.sheet() === null || this.deathOutcome() !== 'rolling') return;
    this.withRollMode({
      kind: 'death_save',
      label: { key: 'sheet.log.deathSave' },
      scopes: ['death_save'],
      ability: null,
      proficient: false,
      run: (mode) => this.resolveDeath(mode),
    });
  }

  private resolveDeath(mode: RollMode): void {
    const sheet = this.sheet();
    if (sheet === null) return;
    if (this.deathOutcome() !== 'rolling') return;
    const effects = liveEffects(sheet);
    const bonus = this.rollBonus(
      effects,
      ['death_save'],
      null,
      this.rollContext(sheet.character, effects, false),
    );
    const roll = rollD20(bonus.modifier, mode);
    const outcome = resolveDeathSave(
      {
        successes: sheet.combat.deathSaveSuccesses,
        failures: sheet.combat.deathSaveFailures,
      },
      roll,
    );
    this.showRoll(
      this.rollCard(
        { key: 'sheet.log.deathSave' },
        d20Dice(roll),
        roll.total,
      ),
      () => this.applyDeathSave(outcome, roll),
    );
  }

  /** The card answers the save only when the dice settle, so the player reads
   *  the pip before it fills. Dismissing the tumble settles it at once. */
  private applyDeathSave(outcome: DeathSaveOutcome, roll: D20Roll): void {
    this.update((current) => applyDeathSave(current, outcome, roll, this.t, Date.now));
  }

  /** The manual buttons move the same counters, so a table that rolled its own
   *  dice records the result without the app deciding it. */
  adjustDeathSave(result: 'success' | 'failure', delta: number): void {
    this.update((sheet) => adjustDeathSave(sheet, result, delta));
  }

  saveModifier(
    character: SheetData['character'],
    ability: AbilityCode,
    effects: readonly SheetEffect[] = [],
  ): number {
    const modifier = abilityModifier(effectiveAbilityScore(character, ability, effects));
    if (this.saveProficient(character, ability, effects)) {
      return modifier + this.proficiencyBonus(character);
    }
    return modifier;
  }

  private saveProficient(
    character: SheetData['character'],
    ability: AbilityCode,
    effects: readonly SheetEffect[] = [],
  ): boolean {
    const entry = character.abilities.find((row) => row.ability === ability);
    return (
      entry?.proficient === true ||
      effects.some((effect) => effect.saveProficiencies.includes(ability))
    );
  }

  /** What a conditional modifier knows that the roll does not carry: the
   *  character's own numbers and whether this roll already adds proficiency. */
  private rollContext(
    character: SheetData['character'],
    effects: readonly SheetEffect[],
    proficient: boolean,
  ): RollContext {
    const abilityScores = {} as Record<AbilityCode, number>;
    for (const ability of ABILITY_CODES) {
      abilityScores[ability] = effectiveAbilityScore(character, ability, effects);
    }
    return {
      proficiencyBonus: this.proficiencyBonus(character),
      proficient,
      abilityScores,
      level: character.classes.reduce((sum, entry) => sum + entry.level, 0),
    };
  }

  private abilityScore(ability: AbilityCode): number {
    const character = this.character();
    if (character === null) return 10;
    const sheet = this.sheet();
    const effects = sheet === null ? [] : liveEffects(sheet);
    return effectiveAbilityScore(character, ability, effects);
  }

  /** One formula for the whole sheet: the same one `deriveSheet` uses, so a
   *  roll and the tile that shows the bonus cannot disagree. */
  proficiencyBonus(character: SheetData['character']): number {
    const level = character.classes.reduce((sum, entry) => sum + entry.level, 0);
    return proficiencyBonusFor(level);
  }

  // ---- advantage ----

  modeLabel(mode: RollMode): string {
    return this.locale.t({ key: `advantage.mode.${mode}` });
  }

  kindLabel(kind: RollKind): string {
    return this.locale.t({ key: `advantage.kind.${kind}` });
  }

  preferenceLabel(preference: AdvantagePreference): string {
    return this.locale.t({ key: `advantage.${preference}` });
  }

  /** The dice row is hidden from a screen reader, so the line says it. */
  spokenPair(dice: readonly RollDie[]): string {
    const kept = dice.find((die) => die.counted)?.value ?? 0;
    const other = dice.find((die) => die.counted === false)?.value ?? kept;
    return this.locale.t({ key: 'advantage.keptOther', values: { kept, other } });
  }

  rollPreference(kind: RollKind): AdvantagePreference {
    return this.character()?.rules.rollPreferences?.[kind]
      ?? this.advantage.defaults()[kind]
      ?? 'never';
  }

  defaultPreference(kind: RollKind): AdvantagePreference {
    return this.advantage.defaults()[kind] ?? 'never';
  }

  /** An empty choice drops the character's row, so the app default applies. */
  setRollPreference(kind: RollKind, preference: AdvantagePreference | ''): void {
    this.update((sheet) => {
      const rollPreferences = { ...sheet.character.rules.rollPreferences };
      if (preference === '') delete rollPreferences[kind];
      else rollPreferences[kind] = preference;
      const rules = { ...sheet.character.rules, rollPreferences };
      return { ...sheet, character: { ...sheet.character, rules } };
    });
  }

  confirmRoll(): void {
    const pending = this.pendingRoll();
    if (pending === null) return;
    const mode = this.chosenMode();
    this.pendingRolls.update((queue) => queue.slice(1));
    pending.run(mode);
  }

  cancelRoll(): void {
    this.pendingRolls.update((queue) => queue.slice(1));
  }

  /** Asks first when the habit and the effects disagree. Nothing is spent
   *  until `run`. */
  private withRollMode(request: D20Request): void {
    const sheet = this.sheet();
    if (sheet === null) return;
    const effects = liveEffects(sheet);
    const preview = effectRollBonus(
      effects,
      request.scopes,
      request.ability,
      this.rollContext(sheet.character, effects, request.proficient),
      { turn: this.usedTurn(), rest: this.usedRest() },
    );
    const plan = planRoll(this.rollPreference(request.kind), preview);
    const run = (mode: RollMode): void => {
      this.rollReason = this.reasonFor(mode, request.kind, preview);
      request.run(mode);
      this.rollReason = null;
    };
    if (!plan.ask) {
      run(plan.mode);
      return;
    }
    this.pendingRolls.update((queue) => [
      ...queue,
      {
        label: this.locale.t(request.label),
        kind: request.kind,
        suggested: plan.mode,
        effects: preview.notes.filter(isModeNote),
        run,
      },
    ]);
  }

  private reasonFor(mode: RollMode, kind: RollKind, preview: EffectRollBonus): string | null {
    if (mode === 'normal') return null;
    const label = this.locale.t({ key: `advantage.mode.${mode}` });
    const sources = preview.notes
      .filter((note) => note.key === `sheet.roll.effect.${mode}`)
      .map((note) => String(note.values?.['effect'] ?? ''));
    if (sources.length > 0) {
      return this.locale.t({
        key: 'advantage.reason.effects',
        values: { mode: label, source: sources.join(', ') },
      });
    }
    if (mode !== 'advantage' || this.rollPreference(kind) !== 'always') {
      return this.locale.t({ key: 'advantage.reason.choice', values: { mode: label } });
    }
    let key: MessageKey = 'advantage.reason.app';
    if (this.character()?.rules.rollPreferences?.[kind] !== undefined) {
      key = 'advantage.reason.character';
    }
    return this.locale.t({
      key,
      values: { mode: label, kind: this.locale.t({ key: `advantage.kind.${kind}` }) },
    });
  }

  // ---- ability checks, saves and initiative ----

  /** A plain ability check is the modifier and nothing else: proficiency
   *  belongs to a save, and a skill carries its own. */
  rollAbilityCheck(ability: AbilityCode): void {
    this.rollAgainst(
      { key: 'sheet.log.check', values: { action: this.abilityName(ability) } },
      abilityModifier(this.abilityScore(ability)),
      'check',
      ability,
    );
  }

  rollSavingThrow(ability: AbilityCode): void {
    const character = this.character();
    const sheet = this.sheet();
    if (character === null || sheet === null) return;
    const effects = liveEffects(sheet);
    this.rollAgainst(
      { key: 'sheet.log.save', values: { action: this.abilityName(ability) } },
      this.saveModifier(character, ability, effects),
      'save',
      ability,
      this.saveProficient(character, ability, effects),
    );
  }

  rollSkill(skill: SkillSummary): void {
    this.rollAgainst(
      { key: 'sheet.log.check', values: { action: this.skillName(skill) } },
      this.skillBase(skill),
      'check',
      skill.ability,
      skill.proficient || skill.expertise,
      true,
    );
  }

  /** The skill's own bonus without the effects: `rollAgainst` adds those with
   *  the context the conditional rows need. `deriveSheet` prints the same
   *  total, so the row and the roll agree. */
  private skillBase(skill: SkillSummary): number {
    const character = this.character();
    let base = abilityModifier(this.abilityScore(skill.ability));
    if (character === null) return base;
    if (skill.proficient) base += this.proficiencyBonus(character);
    if (skill.expertise) base += this.proficiencyBonus(character);
    return base;
  }

  rollInitiative(): void {
    const computed = this.derived();
    if (computed === null) return;
    this.rollAgainst(
      { key: 'sheet.log.initiative' },
      abilityModifier(this.abilityScore('DEX')),
      'initiative',
      'DEX',
      computed.initiativeProficient,
    );
  }

  /** The effect bonus for one roll, with the limited riders already spent. A
   *  rider that fires is marked before the roll is logged. */
  private rollBonus(
    effects: readonly SheetEffect[],
    scopes: readonly EffectRollScope[],
    ability: AbilityCode | null,
    context?: RollContext,
  ): EffectRollBonus {
    const bonus = effectRollBonus(effects, scopes, ability, context, {
      turn: this.usedTurn(),
      rest: this.usedRest(),
    });
    if (bonus.usedTurn.length > 0) {
      this.usedTurn.update((set) => new Set([...set, ...bonus.usedTurn]));
    }
    if (bonus.usedRest.length > 0) {
      this.usedRest.update((set) => new Set([...set, ...bonus.usedRest]));
    }
    return bonus;
  }

  /** `modifier` is already the character's own bonus; an effect adds to it. The
   *  banner and the log take the same result, so they cannot disagree. */
  private rollAgainst(
    message: MessageRef,
    modifier: number,
    kind: 'check' | 'save' | 'initiative',
    ability: AbilityCode | null,
    proficient = false,
    skill = false,
  ): void {
    const scopes = rollScopes(kind, skill);
    this.withRollMode({
      kind: checkKind(kind, skill),
      label: message,
      scopes,
      ability,
      proficient,
      run: (mode) => {
        const sheet = this.sheet();
        if (sheet === null) return;
        const effects = liveEffects(sheet);
        const bonus = this.rollBonus(
          effects,
          scopes,
          ability,
          this.rollContext(sheet.character, effects, proficient),
        );
        const roll = rollD20(modifier + bonus.modifier, mode);
        const riders = this.rollEffectDice(bonus.dice);
        const total = roll.total + riders.total;
        this.showRoll(this.rollCard(message, d20Dice(roll), total));
        this.update((current) => ({
          ...current,
          rollLog: this.appendLogs(current.rollLog, [
            {
              ...this.logMessage(message, kind),
              formula: d20Formula(roll.dice.length),
              total,
              detail: this.rollDetail(roll, bonus, riders, effects, false),
            },
          ]),
        }));
      },
    });
  }

  // ---- actions and rolls ----

  rollStep(
    action: ActionDetail,
    step: ActionStep,
    slotLevel: number | null = null,
    extraEffects: readonly ActionStep[] = [],
    after?: () => void,
  ): void {
    const sheet = this.sheet();
    if (sheet === null) return;
    const cast = this.castAt(action, step, slotLevel);
    const effects = extraEffects.map((effect) => {
      const index = action.steps.indexOf(effect);
      if (index === -1) return effect;
      return cast.action.steps[index] ?? effect;
    });
    const replaced = [cast.step, ...effects].find((entry) =>
      this.replacesConcentration(entry, cast.action, sheet),
    );
    if (replaced !== undefined) {
      this.pendingReplace.set({ action: cast.action, step: cast.step, effects, after });
      return;
    }
    this.askTarget({ action: cast.action, step: cast.step, effects, after });
  }

  /** A concentration step replaces a live one under a different name. */
  private replacesConcentration(
    step: ActionStep,
    action: ActionDetail,
    sheet: SheetData,
  ): boolean {
    if (step.kind !== 'apply_effect' || !step.concentration) return false;
    if (sheet.concentration === null) return false;
    const name = effectName(action, step, (value) => this.display(value));
    return sheet.concentration.name !== name;
  }

  /** The chosen slot replaces the base damage and the cost level; the step
   *  keeps its position, so the button that was pressed still rolls. */
  private castAt(
    action: ActionDetail,
    step: ActionStep,
    slotLevel: number | null,
  ): { action: ActionDetail; step: ActionStep } {
    const base = slotLevel === null ? action : spellCastAt(action, slotLevel);
    const typed = this.withDamageType(base, this.selectedDamageTypeFor(action));
    const index = action.steps.indexOf(step);
    const castStep = index === -1 ? step : typed.steps[index] ?? step;
    return { action: typed, step: castStep };
  }

  /** The player accepted ending the current concentration in favour of the
   *  pending action's effect. */
  confirmReplace(): void {
    const pending = this.pendingReplace();
    this.pendingReplace.set(null);
    if (pending === null) return;
    this.askTarget(pending);
  }

  cancelReplace(): void {
    this.pendingReplace.set(null);
  }

  private askTarget(cast: PendingCast): void {
    if ([cast.step, ...cast.effects].some((step) => step.askOnSelf)) {
      this.pendingTarget.set(cast);
      return;
    }
    this.applyRoll(cast.action, cast.step, cast.effects, cast.after);
  }

  confirmTarget(onSelf: boolean): void {
    const pending = this.pendingTarget();
    this.pendingTarget.set(null);
    if (pending === null) return;
    if (onSelf) {
      this.applyRoll(pending.action, pending.step, pending.effects, pending.after);
      return;
    }
    const effects = pending.effects.map(castElsewhere);
    this.applyRoll(pending.action, castElsewhere(pending.step), effects, pending.after);
  }

  cancelTarget(): void {
    this.pendingTarget.set(null);
  }

  /** A step that throws a d20 asks how many first. `after` runs once the roll
   *  has happened, never on a cancel. */
  private applyRoll(
    action: ActionDetail,
    step: ActionStep,
    effects: readonly ActionStep[],
    after?: () => void,
  ): void {
    const run = (mode: RollMode): void => {
      this.resolveStep(action, step, effects, mode);
      after?.();
    };
    const request = this.d20Request(action, step);
    if (request === null) {
      run('normal');
      return;
    }
    this.withRollMode({ ...request, run });
  }

  private d20Request(action: ActionDetail, step: ActionStep): Omit<D20Request, 'run'> | null {
    const character = this.character();
    const sheet = this.sheet();
    if (character === null || sheet === null) return null;
    const values = { action: this.display(action.name) };
    if (step.kind === 'attack') {
      let kind: RollKind = 'weapon_attack';
      if (step.proficiency === 'spell') kind = 'spell_attack';
      return {
        kind,
        label: { key: 'sheet.log.attack', values },
        scopes: attackScopes(step),
        ability: step.ability,
        proficient: step.proficiency !== 'none',
      };
    }
    if (step.kind !== 'save' && step.kind !== 'check') return null;
    let proficient = false;
    let key: MessageKey = 'sheet.log.check';
    if (step.kind === 'save') {
      key = 'sheet.log.save';
      if (step.ability !== null) {
        proficient = this.saveProficient(character, step.ability, liveEffects(sheet));
      }
    }
    return {
      kind: checkKind(step.kind, false),
      label: { key, values },
      scopes: rollScopes(step.kind),
      ability: step.ability,
      proficient,
    };
  }

  private resolveStep(
    action: ActionDetail,
    step: ActionStep,
    effects: readonly ActionStep[],
    mode: RollMode,
  ): void {
    const sheet = this.sheet();
    if (sheet === null || this.character() === null) return;
    const outcome = this.rollsFor(sheet, action, step, mode);
    // An applied effect logs itself, so it is the one step with no roll entry.
    const appliesEffect = step.kind === 'apply_effect' || effects.length > 0;
    if (outcome.entries.length === 0 && !appliesEffect) return;
    if (outcome.display !== null) this.showRoll(outcome.display);
    this.update((current) =>
      this.applyAction(current, action, step, outcome.entries, effects),
    );
  }

  /** A roll also spends the action's costs and starts the effect its step
   *  declares; a spell cast also starts the effects its other steps declare.
   *  The app warns (the log says what happened) but never blocks. */
  private applyAction(
    sheet: SheetData,
    action: ActionDetail,
    step: ActionStep,
    entries: readonly CharacterRollLogEntry[],
    effects: readonly ActionStep[] = [],
  ): SheetData {
    let next: SheetData = {
      ...sheet,
      rollLog: this.appendLogs(sheet.rollLog, entries),
    };
    for (const cost of action.costs) next = this.applyCost(next, cost);
    if ((step.kind === 'spend' || step.kind === 'regain') && step.resource !== null) {
      const amount = step.amount ?? 1;
      next = adjustResource(next, step.resource, step.kind === 'spend' ? amount : -amount);
    }
    if (step.kind === 'attack' && action.ammunition !== undefined && action.ammunition !== null) {
      next = spendAmmunition(next, action.ammunition);
    }
    if (step.kind === 'apply_effect') next = this.applyEffect(next, action, step);
    if (step.healsSelf) next = withRegained(next, step.temporary === true, entries[0]?.total ?? 0);
    for (const effect of effects) {
      if (effect.kind === 'apply_effect') next = this.applyEffect(next, action, effect);
    }
    return next;
  }

  private applyCost(sheet: SheetData, cost: SheetData['actions'][number]['costs'][number]): SheetData {
    if (cost.kind === 'resource' && cost.resource !== null) {
      return adjustResource(sheet, cost.resource, cost.amount);
    }
    if (cost.kind === 'spell_slot') {
      return spendSlot(sheet, cost.pool ?? 'spellcasting', cost.level ?? 1, cost.amount);
    }
    return sheet;
  }

  private applyEffect(
    sheet: SheetData,
    action: ActionDetail,
    step: ActionStep,
  ): SheetData {
    const name = effectName(action, step, (value) => this.display(value));
    const owner = effectOwner(action);
    const id = sheet.activeEffects.reduce((max, effect) => Math.max(max, effect.id), 0) + 1;
    const remaining = step.duration === null ? null : durationToRounds(step.duration);
    const effect = {
      id,
      ...owner,
      effect: step.effect,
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
        ...owner,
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
      conditions: withAppliedCondition(sheet.conditions, step.condition, remaining),
      concentration,
      rollLog: this.appendLogs(sheet.rollLog, [
        this.logMessage({ key: 'sheet.log.applied', values: { name } }, 'other'),
      ]),
    };
  }

  /** One entry per thing the step rolls, plus the dice the banner shows. An
   *  attack rolls its own damage too, because the pack declares the dice beside
   *  the attack; the banner shows the d20 that decided it. */
  private rollsFor(
    sheet: SheetData,
    action: ActionDetail,
    step: ActionStep,
    mode: RollMode,
  ): { entries: CharacterRollLogEntry[]; display: RollDisplay | null } {
    const character = sheet.character;
    const effects = liveEffects(sheet);
    if (step.kind === 'note') {
      return {
        entries: [
          this.logMessage(
            {
              key: 'sheet.log.note',
              values: { action: this.display(action.name), note: this.display(step.label) },
            },
            'other',
          ),
        ],
        display: null,
      };
    }
    if (step.kind === 'attack') {
      const bonus = this.rollBonus(
        effects,
        attackScopes(step),
        step.ability,
        this.rollContext(character, effects, step.proficiency !== 'none'),
      );
      const modifier = this.attackModifier(character, step, effects) + bonus.modifier;
      const roll = rollD20(modifier, mode);
      const riders = this.rollEffectDice(bonus.dice);
      const message: MessageRef = {
        key: 'sheet.log.attack',
        values: { action: this.display(action.name) },
      };
      return {
        entries: [
          {
            ...this.logMessage(message, 'attack'),
            formula: d20Formula(roll.dice.length),
            total: roll.total + riders.total,
            detail: this.rollDetail(roll, bonus, riders, effects, true),
          },
        ],
        display: this.rollCard(
          message,
          d20Dice(roll),
          roll.total + riders.total,
        ),
      };
    }
    if (step.kind === 'save' || step.kind === 'check') {
      const scopes = rollScopes(step.kind);
      const proficient =
        step.kind === 'save' && step.ability !== null
          ? this.saveProficient(character, step.ability, effects)
          : false;
      const bonus = this.rollBonus(
        effects,
        scopes,
        step.ability,
        this.rollContext(character, effects, proficient),
      );
      let base = step.bonus;
      if (step.ability !== null) {
        base = this.saveModifier(character, step.ability, effects);
      }
      const roll = rollD20(base + bonus.modifier, mode);
      const riders = this.rollEffectDice(bonus.dice);
      const detail = this.rollDetail(roll, bonus, riders, effects, false);
      const message: MessageRef =
        step.kind === 'save'
          ? { key: 'sheet.log.save', values: { action: this.display(action.name) } }
          : { key: 'sheet.log.check', values: { action: this.display(action.name) } };
      return {
        entries: [
          {
            ...this.logMessage(message, step.kind === 'save' ? 'save' : 'check'),
            formula: d20Formula(roll.dice.length),
            total: roll.total + riders.total,
            detail: withDc(step.dc, detail, (message) => this.locale.t(message)),
          },
        ],
        display: this.rollCard(
          message,
          d20Dice(roll),
          roll.total + riders.total,
        ),
      };
    }
    if (step.kind === 'damage' || step.kind === 'heal') {
      if (step.dice === null) return { entries: [], display: null };
      const dice = step.dice;
      const roll = rollDice(dice);
      if (roll === null) return { entries: [], display: null };
      const bonus = step.damageBonus + stepBonusValue(step, this.resourceContext());
      const total = roll.total + bonus;
      const message: MessageRef = {
        key: rollLogKey(step),
        values: { action: this.display(action.name) },
      };
      return {
        entries: [
          {
            ...this.logMessage(message, 'damage'),
            formula: dice,
            total,
            detail: join(roll.dice.join(', '), bonus !== 0 ? this.signed(bonus) : ''),
          },
        ],
        display: this.rollCard(
          message,
          roll.dice.map((value) => ({ sides: diceSides(dice), value })),
          total,
        ),
      };
    }
    if (step.kind === 'spend' || step.kind === 'regain') {
      return {
        entries: [
          this.logMessage(
            {
              key: 'sheet.log.note',
              values: { action: this.display(action.name), note: this.display(step.label) },
            },
            'other',
          ),
        ],
        display: null,
      };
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
      notes.push(`${rider.dice} ${damageLabel(rider.damageType, this.t)}`);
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
        parts.push(
          this.locale.t({ key: 'sheet.log.critical', values: { threshold } }),
        );
      } else if (roll.natural === 1) {
        parts.push(this.locale.t({ key: 'sheet.log.naturalOne' }));
      }
    }
    const single = roll.dice.length === 1;
    for (const note of bonus.notes) {
      if (single && isModeNote(note)) continue;
      parts.push(this.locale.t(note));
    }
    for (const note of riders.notes) parts.push(note);
    if (parts.length === 0) return null;
    return parts.join(' · ');
  }

  /** The damage a hit deals: one log row and one banner line per damage type,
   *  both built from the same roll so the two cannot drift. */
  private damageRolls(
    action: ActionDetail,
    step: ActionStep,
  ): { entries: CharacterRollLogEntry[]; lines: RollLine[] } {
    const sheet = this.sheet();
    if (sheet === null) return { entries: [], lines: [] };
    const effects = liveEffects(sheet);
    const scopes: EffectRollScope[] =
      step.kind === 'attack' && step.proficiency !== 'spell'
        ? ['weapon_damage']
        : ['spell_damage'];
    const bonus = this.rollBonus(
      effects,
      scopes,
      step.ability,
      this.rollContext(sheet.character, effects, false),
    );
    const riders = this.rollEffectDice(bonus.dice);
    const entries: CharacterRollLogEntry[] = [];
    const lines: RollLine[] = [];
    for (const [index, damage] of step.damage.entries()) {
      const roll = rollDice(damage.dice);
      if (roll === null) continue;
      const extraModifier = index === 0 ? bonus.modifier : 0;
      const extraDice = index === 0 ? riders.total : 0;
      const total = roll.total + step.damageBonus + extraModifier + extraDice;
      const label = damageLabel(damage.type, this.t);
      const detail =
        index === 0 && riders.notes.length > 0
          ? join(label, riders.notes.join(' · '))
          : label;
      entries.push({
        ...this.logMessage(
          { key: 'sheet.log.actionDamage', values: { action: this.display(action.name) } },
          'damage',
        ),
        formula: damage.dice,
        total,
        detail,
      });
      lines.push({
        label,
        dice: roll.dice.map((value) => ({ sides: diceSides(damage.dice), value })),
        modifier: step.damageBonus + extraModifier,
        total,
      });
    }
    return { entries, lines };
  }

  /** The Attack action grants one roll per weapon attack; log each. */
  rollAll(action: ActionDetail, step: ActionStep, slotLevel: number | null = null): void {
    const count = action.attacks ?? 1;
    for (let index = 0; index < count; index += 1) this.rollStep(action, step, slotLevel);
  }

  /** Only a pair of dice needs saying why it was thrown. */
  private pairReason(dice: readonly RollDie[]): string | undefined {
    if (!dice.some((die) => die.kept)) return undefined;
    return this.rollReason ?? undefined;
  }

  /** The faces plus what the sheet adds to them must equal the total on
   *  screen, so the banner shows the arithmetic as well as the answer. */
  private rollCard(
    label: MessageRef,
    dice: RollDie[],
    total: number,
    extra: RollLine[] = [],
  ): RollDisplay {
    return {
      label: this.locale.t(label),
      dice,
      modifier: total - diceSum(dice),
      total,
      extra,
      why: this.pairReason(dice),
    };
  }

  /** The dice banner: the faces tumble for one second, then settle on what
   *  the roll already produced. The animation never changes the result; a card
   *  the tumble would answer early is written by `settled` at the end. */
  private showRoll(display: RollDisplay, settled?: () => void): void {
    this.stopRoll();
    this.rollDisplay.set(display);
    this.shownDice.set(
      display.dice.map((die) => ({ ...die, value: randomFace(die.sides, Math.random) })),
    );
    this.shownExtra.set(display.extra.map((line) => tumbles(line, Math.random)));
    this.rolling.set(true);
    this.rollSettled = settled ?? null;
    let ticks = 0;
    this.rollTimer = setInterval(() => {
      ticks += 1;
      if (ticks >= ROLL_TICKS) {
        this.stopRoll();
        return;
      }
      this.shownDice.set(
        display.dice.map((die) => ({ ...die, value: randomFace(die.sides, Math.random) })),
      );
      this.shownExtra.set(display.extra.map((line) => tumbles(line, Math.random)));
    }, ROLL_TICK_MS);
  }

  clearRoll(): void {
    this.stopRoll();
    this.rollDisplay.set(null);
    this.shownDice.set([]);
    this.shownExtra.set([]);
  }

  private stopRoll(): void {
    if (this.rollTimer !== null) clearInterval(this.rollTimer);
    this.rollTimer = null;
    const display = this.rollDisplay();
    if (display !== null) {
      this.shownDice.set(display.dice);
      this.shownExtra.set(display.extra);
    }
    this.rolling.set(false);
    const settled = this.rollSettled;
    this.rollSettled = null;
    if (settled !== null) settled();
  }

  ngOnDestroy(): void {
    this.stopRoll();
    if (this.saveTimer !== null) clearTimeout(this.saveTimer);
    if (this.logClockTimer !== null) clearInterval(this.logClockTimer);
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
          actionUses: sheet.actionUses,
          spellSlots: sheet.spellSlots,
          rollLog: sheet.rollLog,
          armourClassOverride: sheet.character.rules.armourClassOverride,
          speedOverride: sheet.character.rules.speedOverride,
          rollPreferences: sheet.character.rules.rollPreferences,
        })
        .catch((error) =>
          this.problems.set([
            messageOf(error, this.locale.t({ key: 'error.saveSheet' })),
          ]),
        );
    }, 400);
  }

  /** A new row keeps the words it was written with and the message behind
   *  them, so a later language switch changes the row rather than the past. */
  private logMessage(
    message: MessageRef,
    kind: CharacterRollLogEntry['kind'],
  ): CharacterRollLogEntry {
    return logMessage(message, kind, this.t, Date.now);
  }

  logDetail(entry: CharacterRollLogEntry): string | null {
    if (entry.detailKey !== null) {
      const rendered = this.locale.tStored(entry.detailKey, null);
      if (rendered !== null) return rendered;
    }
    return entry.detail;
  }

  private appendLogs(
    log: readonly CharacterRollLogEntry[],
    entries: readonly CharacterRollLogEntry[],
  ): CharacterRollLogEntry[] {
    return appendLogs(log, entries, Date.now);
  }
}

function titleCase(value: string): string {
  if (value === '') return value;
  return value.charAt(0).toUpperCase() + value.slice(1);
}

/** The spell still runs its time and holds concentration, but changes
 *  nothing on this sheet. */
function castElsewhere(step: ActionStep): ActionStep {
  if (!step.askOnSelf) return step;
  return { ...step, effect: null, condition: null, healsSelf: false };
}

function effectName(
  action: ActionDetail,
  step: ActionStep,
  render: RenderText,
): string {
  if (step.label.length === 0) return render(action.name);
  return render(step.label);
}

/** The action's owner is the effect's provenance: an effect a spell started
 *  follows the spell's name when a pack is rewritten, while a core action
 *  owns nothing and keeps the text it was given. */
function effectOwner(action: ActionDetail): {
  spell: Ref | null;
  feature: Ref | null;
  item: Ref | null;
} {
  if (action.ownerKind === 'spell') {
    return { spell: action.owner, feature: null, item: null };
  }
  if (action.ownerKind === 'feature') {
    return { spell: null, feature: action.owner, item: null };
  }
  if (action.ownerKind === 'item') {
    return { spell: null, feature: null, item: action.owner };
  }
  return { spell: null, feature: null, item: null };
}

function isModeNote(note: MessageRef): boolean {
  return note.key === 'sheet.roll.effect.advantage' || note.key === 'sheet.roll.effect.disadvantage';
}

function checkKind(kind: 'check' | 'save' | 'initiative', skill: boolean): RollKind {
  if (kind !== 'check') return kind;
  if (skill) return 'skill_check';
  return 'ability_check';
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

function rollScopes(
  kind: 'save' | 'check' | 'initiative',
  skill = false,
): EffectRollScope[] {
  if (kind === 'save') return ['save'];
  if (kind === 'initiative') return ['initiative', 'ability_check', 'skill_check'];
  if (skill) return ['ability_check', 'skill_check'];
  return ['ability_check'];
}

function withDc(
  dc: number | null,
  detail: string | null,
  t: Translate,
): string | null {
  if (dc === null) return detail;
  return join(t({ key: 'sheet.dcOnly', values: { dc } }), detail);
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

/** An effect step that names a condition adds it to the tracked list with the
 *  step's countdown; an existing row is extended, not duplicated. */
function withAppliedCondition(
  conditions: readonly CharacterCondition[],
  condition: Ref | null,
  remaining: number | null,
): CharacterCondition[] {
  if (condition === null) return [...conditions];
  const found = conditions.find((entry) => entry.condition === condition);
  if (found === undefined) {
    return [...conditions, { condition, remainingRounds: remaining, severity: 1 }];
  }
  return conditions.map((entry) =>
    entry.condition === condition
      ? { ...entry, remainingRounds: longerRemaining(entry.remainingRounds, remaining) }
      : entry,
  );
}

/** An indefinite condition stays indefinite; otherwise the longer count wins. */
function longerRemaining(left: number | null, right: number | null): number | null {
  if (left === null || right === null) return null;
  return Math.max(left, right);
}

/** A heal or damage step's value bonus, beside its dice. */
function withDamageBonus(dice: string, bonus: number): string {
  if (bonus === 0) return dice;
  if (bonus > 0) return `${dice}+${bonus}`;
  return `${dice}${bonus}`;
}

function rollLogKey(step: ActionStep): MessageKey {
  if (step.kind === 'damage') return 'sheet.log.actionDamage';
  if (step.temporary) return 'sheet.log.actionTempHp';
  return 'sheet.log.actionHeal';
}

function stepBonusValue(step: ActionStep, context: ResourceContext): number {
  const bonus = step.valueBonus;
  if (bonus === undefined || bonus === null) return 0;
  const terms: PackResourceTerm[] = [
    {
      kind: bonus.kind,
      amount: bonus.amount,
      ability: bonus.ability,
      class: bonus.class,
    },
  ];
  return resourceMax(terms, context) ?? 0;
}

function optionalNumber(value: string): number | null {
  if (value.trim() === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) return null;
  return Math.floor(number);
}

function messageOf(error: unknown, fallback: string): string {
  if (error instanceof Error) return error.message;
  return fallback;
}
