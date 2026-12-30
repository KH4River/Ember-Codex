import {
  DestroyRef,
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
import { NgTemplateOutlet } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom, skip } from 'rxjs';

import { CharactersService } from '@/characters/characters.service';
import { PortraitFilesService } from '../../shell/portrait-files.service';
import { proseSections, type ProseSection } from '@/characters/prose';
import { recentLog } from '@/characters/rollLog';
import type { RollMode } from '@/characters/advantage';
import type { RollKind } from '@/models/Advantage';
import {
  rollPreferenceRows,
  setRollPreference,
  type PreferenceChoice,
} from '@/characters/sheetPreferences';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  signed,
  deriveSheet,
} from '@/characters/derive';
import { writeItem } from '@/components/entry-dialog/write-item';
import type { MessageKey } from '@/i18n/en';
import type { DisplayText, MessageRef } from '@/i18n/messages';
import { LocaleService } from '@/locale/locale.service';
import type {
  ActionDetail,
  ActionStep,
  ActiveEffect,
  RestTrigger,
  SheetData,
  SheetFeatureContent,
  SheetMetamagicContent,
  SheetSpellContent,
  SkillSummary,
} from '@/models/Sheet';
import type { CharacterRollLogEntry } from '@/models/Character';
import type { AbilityCode, Ref } from '@/models/ContentPack';
import { abilityShortLabel } from '@/i18n/vocabulary';
import type { Translate } from '@/packs/diagnostics';
import {
  abilityGroups,
  actionGroups,
  canCast,
  actionSections,
  activationOf,
  carriedWeight,
  classLine,
  deathState,
  featureGroups,
  hpStatus,
  isTracker,
  passiveRows,
  resourceForAction,
  resourceText,
  actionText,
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
import { toggleInspiration } from '@/characters/sheetInspiration';
import { movedIndex, viewForKey } from '@/characters/sheetKeys';
import { ABILITY_CODES } from '@/models/Character';
import {
  canLevelUp,
  changeExperience,
  experienceAmount,
  experienceNotice,
  experienceText,
  identityRows,
  toolRows,
  trainingRows,
} from '@/characters/sheetProfile';
import {
  conditionInfo,
  featureDetailLine,
  featureInfo,
  spellInfo,
  textInfo,
  type SheetInfo,
} from '@/characters/sheetInfo';
import { COIN_KINDS, coinsOf, gainCoins, spendCoins } from '@/characters/coins';
import type { CoinKind } from '@/models/Character';
import {
  addCreatedItem,
  inventoryEntries,
  removeItem,
  setQuantity,
  toggleAttuned,
  toggleEquipped,
  togglePact,
  type InventoryEntry,
} from '@/characters/sheetItems';
import {
  diceSum,
  randomFace,
  spokenPair,
  tumbles,
  type RollDie,
  type RollDisplay,
  type RollLine,
} from '@/characters/sheetDice';
import {
  ABILITY_NAMES,
  conditionName,
  conditionTiming,
  rangeText,
  effectTiming,
  resourcePipLabel,
  restsLeftLabel,
  slotPipLabel,
  damageLabel,
  join,
  optionalNumber,
  extraSpeedText,
  senseText,
} from '@/characters/sheetText';
import {
  adjustResource,
  pips,
  resourceMax as sheetResourceMax,
  spendSlot,
  usesText,
  type Pip,
} from '@/characters/sheetResources';
import { activeEffectSummary } from '@/characters/sheetEffectText';
import { concentrationTrack, offeredConditions } from '@/characters/sheetStatus';
import {
  hitDiceLeft,
  hitDicePool,
  type HitDicePoolRow,
  type HitDiceSpend,
} from '@/characters/sheetHitDice';
import { adjustDeathSave, canAct, deathNote, deathSaves, setTempHp, withHealing } from '@/characters/sheetHp';
import { vitals } from '@/characters/sheetVitals';
import { restChangeMoments, type RestMoment } from '@/characters/choiceChange';
import {
  addCondition,
  endEffect,
  removeCondition,
  endConcentration,
  resetTurns,
} from '@/characters/sheetCombat';
import {
  proficiencyBonus,
  hitText,
} from '@/characters/sheetRolls';
import {
  castAt,
  damageForStep,
} from '@/characters/sheetOutcomes';
import {
  finishTurn,
  restActions,
  restActionUsed,
  runRestAction,
} from '@/characters/sheetRest';
import {
  spellStep,
  type PlayStep,
} from '@/characters/sheetPlay';
import {
  appendLogs,
  clearLog,
  logDetail,
  logLabel,
  logMessage,
  logTime,
  type StoredText,
} from '@/characters/sheetLog';
import { createSheetStore, failureText, type SheetState } from '@/characters/sheetStore';
import { effectsWithSkill, modeWithSkill, rollFlow, type Prompt } from '@/characters/rollFlow';
import {
  actionSubtitle,
  reactionLabel,
  rowButtons,
  rowPress,
  type RowButtons,
  type SubtitlePart,
} from '@/characters/sheetActions';
import {
  castingLines,
  metamagicOptions,
  noSlots,
  spellCells,
  spellExtras,
  type MetamagicOption,
  type CastChoice,
  type SpellCast,
  type SpellCells,
  type SpellExtra,
} from '@/characters/sheetSpells';
import { AppMenu } from '@/components/app-menu/app-menu';

/** The local sheet. It rolls what the content declares and tracks the state a
 *  player would otherwise keep on paper; it never decides whether an attack
 *  hits or whether a reaction is legal. */
/** The sheet is one page with one section on screen; the URL names the
 *  section so a reload or the Edit link lands on the same one. */
export type SheetView = 'actions' | 'spells' | 'inventory' | 'features';

interface ViewTab {
  view: SheetView;
  label: MessageKey;
}

const VIEW_TABS: ViewTab[] = [
  { view: 'actions', label: 'sheet.tab.actions' },
  { view: 'spells', label: 'sheet.tab.spells' },
  { view: 'inventory', label: 'sheet.tab.inventory' },
  { view: 'features', label: 'sheet.tab.features' },
];

const DEFAULT_VIEW: SheetView = 'actions';

/** The tumble a roll takes before it settles: 20 ticks of 50 ms, one second. */
const DESKTOP_SUBTITLE: readonly SubtitlePart[] = ['source', 'activation', 'override', 'attacks', 'moment'];

const NO_CELLS: SpellCells = {
  source: '',
  tags: [],
  uses: null,
  hit: null,
  damage: null,
  separate: null,
  heal: null,
  ritual: null,
  blocked: true,
};

const ROLL_TICK_MS = 50;
const ROLL_TICKS = 20;

function viewOf(value: string | null): SheetView {
  const match = VIEW_TABS.find((tab) => tab.view === value);
  if (match === undefined) return DEFAULT_VIEW;
  return match.view;
}

@Component({
  selector: 'app-character-sheet-page',
  host: {
    '(document:keydown)': 'onKey($event)',
    '(window:beforeunload)': 'saveNow()',
  },
  imports: [AppMenu, NgTemplateOutlet, MatButtonModule, MatButtonToggleModule, MatFormFieldModule, MatSelectModule, RouterLink],
  templateUrl: './character-sheet-page.html',
  styleUrls: ['./character-sheet-page.scss', './sheet-header.scss', './sheet-inventory.scss'],
})
export class CharacterSheetPage implements OnInit, OnDestroy {
  private readonly characters = inject(CharactersService);
  private readonly portraits = inject(PortraitFilesService);
  protected readonly locale = inject(LocaleService);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  /** The catalogue bound to this component; the label helpers take a
   *  `Translate` so the same rule serves the view and the log builders. */
  private readonly t: Translate = (message) => this.locale.t(message);
  private readonly stored: StoredText = (key, values) => this.locale.tStored(key, values);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private rollTimer: ReturnType<typeof setInterval> | null = null;
  /** A result the card would answer is written when the tumble settles. */
  private rollSettled: (() => void) | null = null;
  private logClockTimer: ReturnType<typeof setInterval> | null = null;

  readonly uuid = input.required<string>();
  /** The store's state, copied into a signal for the template. */
  private readonly state = signal<SheetState | null>(null);
  readonly store = computed(() => {
    const store = createSheetStore(this.characters, this.uuid());
    store.subscribe(() => this.state.set(store.state()));
    return store;
  });

  /** The prompts and rolls of this sheet, shared with the phone. */
  readonly flow = computed(() => {
    const flow = rollFlow(
      this.store(),
      {
        t: this.t,
        render: (value) => this.display(value),
        now: () => Date.now(),
        random: () => Math.random(),
      },
      (write) => {
        this.heldWrite = write;
      },
    );
    flow.subscribe(() => this.drawPrompt(flow.pending()));
    return flow;
  });
  readonly sheet = computed(() => this.state()?.sheet ?? null);
  /** A minute tick lets the roll log's five-hour window close without a new
   *  roll; the log itself is not a signal of the wall clock. */
  private readonly logClock = signal(Date.now());
  readonly problems = computed(() => {
    const failure = this.state()?.failure;
    if (failure === null || failure === undefined) return [];
    return [failureText(failure, this.uuid(), this.t)];
  });
  readonly notice = signal<string | null>(null);
  readonly damageAmount = signal(0);
  /** A rest is confirmed before it runs: a short rest asks for hit dice, a
   *  long rest states what it restores. */
  readonly restPrompt = signal<'short' | 'long' | null>(null);
  readonly hitDice = signal<HitDiceSpend>({});
  /** A condition's, a spell's or a pool's name opens the text behind it. */
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly conditionInfo = signal<SheetInfo | null>(null);
  /** Wide enough for the reading pane; narrower windows open the text as a card. */
  private readonly wideQuery = window.matchMedia?.('(min-width: 1360px)');
  readonly wide = signal(this.wideQuery?.matches ?? false);
  readonly deathSavePips = [1, 2, 3];
  readonly canCast = computed(() => {
    const sheet = this.sheet();
    const derived = this.derived();
    if (sheet === null || derived === null) return false;
    return canCast(sheet, derived);
  });
  readonly views = computed(() =>
    VIEW_TABS.filter((tab) => tab.view !== 'spells' || this.canCast()),
  );
  readonly activeView = signal<SheetView>(
    viewOf(this.route.snapshot.queryParamMap.get('view')),
  );
  readonly settingsOpen = signal(false);

  /** A spell pressed in Actions that has a level or a type to choose. */
  readonly castQuestion = signal<CastChoice | null>(null);
  /** The spell and Metamagic option being picked for a "cast with Metamagic". */
  readonly metamagicCast = signal<{
    spell: SheetSpellContent;
    level: number;
    ref: string;
    explain: boolean;
  } | null>(null);
  /** What the roll in progress is waiting for. */
  private readonly prompt = signal<Prompt | null>(null);
  readonly pendingReplace = computed(() => this.promptOf('replace'));
  readonly pendingTarget = computed(() => this.promptOf('onSelf'));
  readonly pendingType = computed(() => this.promptOf('damageType'));
  readonly pendingWorked = computed(() => this.promptOf('worked'));
  readonly pendingRoll = computed(() => this.promptOf('mode'));
  readonly pendingConcentrationSave = computed(() => this.promptOf('concentrationSave'));

  /** The last roll, shown above every view so a cast on the Spells tab is as
   *  visible as an attack on the Combat tab. */
  readonly rollDisplay = signal<RollDisplay | null>(null);
  /** The faces currently on screen; the animation changes only these. */
  readonly shownDice = signal<RollDie[]>([]);
  /** The damage lines under the main roll, tumbling with it. */
  readonly shownExtra = signal<RollLine[]>([]);
  readonly rolling = signal(false);
  /** The faces as they read, so the arithmetic on screen matches the dice
   *  during the tumble and not only after it settles. */
  readonly shownTotal = computed(() => diceSum(this.shownDice()));
  readonly pairRolled = computed(() => this.shownDice().some((die) => die.kept));
  readonly chosenSkill = linkedSignal<Ref | null>(() => this.pendingRoll()?.preselected ?? null);
  readonly chosenMode = linkedSignal<RollMode>(() => {
    const pending = this.pendingRoll();
    if (pending === null) return 'normal';
    return modeWithSkill(pending, pending.preselected);
  });
  readonly modeEffects = computed(() => {
    const pending = this.pendingRoll();
    if (pending === null) return [];
    return effectsWithSkill(pending, this.chosenSkill());
  });
  readonly rollModes: readonly RollMode[] = ['disadvantage', 'normal', 'advantage'];
  readonly rollPreferenceRows = computed(() => {
    const state = this.state();
    if (state === null || state.sheet === null) return [];
    return rollPreferenceRows(state.sheet, state.defaults, this.t);
  });
  private readonly settingsClose = viewChild('settingsClose', { read: ElementRef<HTMLElement> });
  private readonly rollConfirm = viewChild('rollConfirm', {
    read: ElementRef<HTMLElement>,
  });
  private readonly targetConfirm = viewChild('targetConfirm', {
    read: ElementRef<HTMLElement>,
  });
  private readonly typeOption = viewChild('typeOption', {
    read: ElementRef<HTMLElement>,
  });
  private readonly workedConfirm = viewChild('workedConfirm', {
    read: ElementRef<HTMLElement>,
  });
  private readonly replaceConfirm = viewChild('replaceConfirm', {
    read: ElementRef<HTMLElement>,
  });
  private readonly saveConfirm = viewChild('saveConfirm', {
    read: ElementRef<HTMLElement>,
  });
  /** A death save's write, held until the dice stop or the card closes. */
  private heldWrite: (() => void) | null = null;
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

  readonly hitDicePool = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return [];
    return hitDicePool(sheet);
  });

  readonly hitDiceLeft = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return 0;
    return hitDiceLeft(sheet);
  });

  /** At 0 hit points the death saves live in the header, so they are visible
   *  from every tab rather than only the overview. */
  readonly isDown = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return false;
    return !canAct(sheet);
  });

  readonly vitals = computed(() => {
    const sheet = this.sheet();
    const derived = this.derived();
    if (sheet === null || derived === null) return null;
    return vitals(sheet, derived);
  });

  readonly deathSaves = computed<ReturnType<typeof deathSaves>>(() => {
    const sheet = this.sheet();
    if (sheet === null) return { successes: 0, failures: 0, outcome: 'rolling' };
    return deathSaves(sheet);
  });

  /** Three failures kill and three successes stabilize; the card stops rolling
   *  at either, and only a correction (the step buttons) moves the count. */
  readonly deathOutcome = computed(() => this.deathSaves().outcome);
  readonly deathNote = computed(() => deathNote(this.deathOutcome()));
  readonly deathState = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return this.locale.t({ key: 'sheet.death.rolling' });
    return deathState(sheet, this.t);
  });

  readonly recentLog = computed(() => recentLog(this.sheet()?.rollLog ?? [], this.logClock()));

  /** One row per carried item: content for the name, weight and price, the
   *  character for how many and whether they are equipped. The order is the
   *  sheet's priority, not the pack's. */
  readonly inventoryRows = computed<InventoryEntry[]>(() => {
    const sheet = this.sheet();
    if (sheet === null) return [];
    return inventoryEntries(sheet, this.t);
  });

  readonly carriedWeight = computed(() => carriedWeight(this.inventoryRows()));

  readonly coinKinds = COIN_KINDS;
  readonly coinKind = signal<CoinKind>('gp');
  readonly coinAmount = signal('');
  readonly shortOfCoins = signal(false);
  readonly purse = computed(() => coinsOf(this.character() ?? { goldCp: 0 }));
  /** What was typed, when it is a whole number above zero. */
  readonly coinCount = computed(() => {
    const count = Number(this.coinAmount());
    if (!Number.isInteger(count) || count <= 0) return null;
    return count;
  });

  readonly trainingRows = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return [];
    return trainingRows(sheet, this.t);
  });

  readonly toolRows = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return [];
    return toolRows(sheet, this.t);
  });

  /** Worn armour outside the character's training is a note, not a block. */
  readonly untrainedArmour = computed<InventoryRow[]>(() => {
    const sheet = this.sheet();
    if (sheet === null) return [];
    return untrainedArmour(sheet, this.inventoryRows());
  });

  readonly identityRows = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return [];
    return identityRows(sheet, this.t);
  });

  readonly experienceText = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return '';
    return experienceText(sheet, this.t);
  });

  readonly experienceNotice = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return null;
    return experienceNotice(sheet, this.t);
  });

  /** Adds the typed amount to the total, or takes it away, and clears it. */
  changeExperience(field: HTMLInputElement, sign: 1 | -1): void {
    const amount = experienceAmount(field.value);
    if (amount === null) return;
    this.update((sheet) => changeExperience(sheet, sign * amount));
    field.value = '';
  }

  /** The rests after which something can change. */
  readonly restChangeMoments = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return [];
    return restChangeMoments(sheet);
  });

  /** The rest just finished, while its changes are still offered. */
  readonly finishedRest = signal<RestMoment | null>(null);

  private offerRestChange(moment: RestMoment): void {
    if (this.restChangeMoments().includes(moment)) this.finishedRest.set(moment);
    else this.finishedRest.set(null);
  }

  readonly canLevelUp = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return false;
    return canLevelUp(sheet);
  });

  readonly featureGroups = computed<FeatureGroup[]>(() => {
    const sheet = this.sheet();
    if (sheet === null) return [];
    return featureGroups(sheet, this.t);
  });

  chosenOptionNames(feature: SheetFeatureContent): string {
    const sheet = this.sheet();
    if (sheet === null) return '';
    return featureDetailLine(sheet, feature, this.t);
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

  readonly castingLines = computed(() =>
    castingLines(this.derived()?.spellcasting ?? [], this.t),
  );

  readonly derived = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return null;
    return deriveSheet(sheet);
  });

  readonly extraSpeedText = computed(() => {
    const derived = this.derived();
    if (derived === null) return '';
    return extraSpeedText(derived, this.t);
  });

  readonly senseText = computed(() => {
    const derived = this.derived();
    if (derived === null) return '';
    return senseText(derived, this.t);
  });

  /** Every skill has a passive score. The three a table asks for by name lead
   *  the list and carry the accent; the rest follow in one alphabetical run
   *  rather than scattered through the skills. */
  readonly passiveRows = computed(() => {
    const derived = this.derived();
    if (derived === null) return [];
    return passiveRows(derived, this.t);
  });

  /** The wide sheet lists the scores as they are written on paper; the shared
   *  order pairs them for the phone's two columns. */
  readonly scoreGroups = computed(() =>
    [...this.abilityGroups()].sort(
      (left, right) => ABILITY_CODES.indexOf(left.ability) - ABILITY_CODES.indexOf(right.ability),
    ),
  );

  readonly abilityGroups = computed(() => {
    const sheet = this.sheet();
    const derived = this.derived();
    if (sheet === null || derived === null) return [];
    return abilityGroups(sheet, derived, this.t);
  });

  signed(value: number): string {
    return signed(value);
  }

  lineFaces(line: RollLine): number {
    return diceSum(line.dice);
  }

  conditionName(ref: string): string {
    const sheet = this.sheet();
    if (sheet === null) return '';
    return conditionName(sheet, ref, this.t);
  }

  /** The installed text for a condition, shown when its name is pressed. */
  showCondition(ref: string): void {
    const sheet = this.sheet();
    if (sheet === null) return;
    this.conditionInfo.set(conditionInfo(sheet, ref, this.t));
  }

  closeCondition(): void {
    this.conditionInfo.set(null);
  }

  /** A spell's name opens its rules text, the way a condition's does. */
  showSpell(spell: SheetSpellContent): void {
    this.conditionInfo.set(spellInfo(spell));
  }

  abilityName(ability: AbilityCode): string {
    return this.locale.t({ key: ABILITY_NAMES[ability] });
  }


  /** The spell slots of one level, so the Spells tab can show the row the
   *  level spends from. */
  slotsForLevel(
    level: number,
  ): { pool: 'spellcasting' | 'pact'; level: number; max: number; spent: number }[] {
    return this.slotRows().filter((slot) => slot.level === level);
  }

  slotPips(slot: { max: number; spent: number }): Pip[] {
    return pips(slot.max, slot.spent);
  }

  slotPipLabel(level: number, pip: Pip): string {
    return slotPipLabel(level, pip, this.t);
  }

  usesText(max: number, spent: number): string {
    return usesText(max, spent);
  }

  spendSlotPip(slot: { pool: 'spellcasting' | 'pact'; level: number }, pip: Pip): void {
    this.update((sheet) => spendSlot(sheet, slot.pool, slot.level, pip.change));
  }

  readonly concentrationTrack = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return null;
    return concentrationTrack(sheet, this.t);
  });

  abilityShort(ability: string): string {
    return abilityShortLabel(ability, ability, this.t);
  }

  // ---- views ----

  /** The signal, not the DOM, holds the choice, so every roll and spend keeps
   *  working after the cards are rebuilt for another view. */
  /** Keys for the sheet itself; anything being typed in or asked keeps its own. */
  onKey(event: KeyboardEvent): void {
    const target = event.target as Element;
    const modified = event.ctrlKey || event.altKey || event.metaKey;
    if (modified || target.closest('input, textarea, mat-select, [role="dialog"]')) {
      return;
    }
    if (event.key === 'Escape') {
      this.closeCondition();
      return;
    }
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      this.moveRow(event, event.key);
      return;
    }
    const view = viewForKey(
      event.key,
      this.views().map((tab) => tab.view),
    );
    if (view) {
      this.selectView(view);
    }
  }

  /** Focuses the next row's main button, so Enter presses it. */
  private moveRow(event: KeyboardEvent, key: 'ArrowUp' | 'ArrowDown'): void {
    const host = this.host.nativeElement as HTMLElement;
    const rows = Array.from(host.querySelectorAll('.pane-mid .action-row'));
    const current = rows.findIndex((row) => row.contains(document.activeElement));
    const row = rows[movedIndex(current, key, rows.length)];
    if (!row) {
      return;
    }
    event.preventDefault();
    const button =
      row.querySelector<HTMLElement>('.cast-chip') ??
      row.querySelector<HTMLElement>('.roll-box') ??
      row.querySelector<HTMLElement>('button');
    button?.focus();
  }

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

  /** The prose that explains a pool: the feature that grants it when the pack
   *  names one, otherwise the feature sharing its name, which is how the SRD
   *  writes Ki, Rage or Channel Divinity. */
  resourceText(resource: SheetData['resources'][number]): string | null {
    const sheet = this.sheet();
    if (sheet === null) return null;
    return resourceText(sheet, resource);
  }

  effectTiming(effect: ActiveEffect): string {
    return effectTiming(effect, this.t);
  }

  conditionTiming(condition: SheetData['conditions'][number]): string {
    return conditionTiming(condition, this.t);
  }

  /** A passive effect can move a standard action to a better activation; the
   *  row then reads and files itself under the activation the effect names. */
  activationOf(action: ActionDetail): ActionDetail['activation'] {
    const sheet = this.sheet();
    if (sheet === null) return action.activation;
    return activationOf(sheet, action);
  }

  /** An overridden standard action earns a row even though it only logs: the
   *  player needs the button the effect just granted. */
  setActionFilter(filter: ActionFilter): void {
    this.actionFilter.set(filter);
  }

  actionSubtitle(action: ActionDetail): string {
    const sheet = this.sheet();
    if (sheet === null) return '';
    return actionSubtitle(sheet, action, this.t, DESKTOP_SUBTITLE);
  }

  /** The row's one roll. A spell with a level or a damage type to choose asks
   *  for it first. */
  rollPrimary(action: ActionDetail): void {
    const sheet = this.sheet();
    if (sheet === null) return;
    const press = rowPress(sheet, action, this.flow().damageType(action.ref));
    if (press === null) return;
    if ('ask' in press) {
      this.castQuestion.set(press.ask);
      return;
    }
    this.flow().start(press.play);
  }

  chooseCastLevel(value: string): void {
    this.castQuestion.update((question) => {
      if (question === null) return null;
      return { ...question, level: Number(value) };
    });
  }

  chooseCastType(type: string): void {
    this.castQuestion.update((question) => {
      if (question === null) return null;
      return { ...question, damageType: type };
    });
  }

  confirmCast(): void {
    const question = this.castQuestion();
    if (question === null) return;
    this.cancelCast();
    this.flow().cast(question);
  }

  cancelCast(): void {
    this.castQuestion.set(null);
  }

  noSlots(cast: SpellCast): boolean {
    return noSlots(cast);
  }

  slotPoolLabel(cast: SpellCast): string {
    if (cast.action.slotPool === 'pact') return this.locale.t({ key: 'sheet.pactSlot' });
    return this.locale.t({ key: 'sheet.slotLevel' });
  }

  buttons(sheet: SheetData, action: ActionDetail): RowButtons {
    return rowButtons(sheet, action);
  }

  hitText(sheet: SheetData, action: ActionDetail): string | null {
    return hitText(sheet, action, this.t);
  }

  useText(use: NonNullable<RowButtons['use']>, action: ActionDetail): string {
    const keys: Record<NonNullable<RowButtons['use']>, MessageKey> = {
      reaction: reactionLabel(action),
      cast: 'sheet.cast',
      override: 'sheet.use',
      primary: 'sheet.use',
    };
    return this.locale.t({ key: keys[use] });
  }

  useRow(use: NonNullable<RowButtons['use']>, action: ActionDetail): void {
    const presses: Record<NonNullable<RowButtons['use']>, () => void> = {
      reaction: () => this.runReaction(action),
      override: () => this.runOverride(action),
      cast: () => this.rollPrimary(action),
      primary: () => this.rollPrimary(action),
    };
    presses[use]();
  }

  useBlocked(use: NonNullable<RowButtons['use']>, action: ActionDetail): boolean {
    return use === 'reaction' && this.restActionUsed(action);
  }

  /** The uses left in the pool an action spends: a Rage row prints 2/3, the
   *  way a spell prints its slots. Null when the action spends no pool. */
  actionUses(action: ActionDetail): string | null {
    const resource = this.resourceForAction(action);
    if (resource === null) return null;
    const max = this.resourceMax(resource);
    if (max === null) return null;
    return usesText(max, resource.spent);
  }

  /** The pool an action spends, when it spends one. A resource row is the
   *  tracker the player presses; its description is the popup behind the name. */
  resourceForAction(action: ActionDetail): SheetData['resources'][number] | null {
    const sheet = this.sheet();
    if (sheet === null) return null;
    return resourceForAction(sheet, action);
  }

  /** One square per use, read the way a spell's slot pips are. */
  actionUsePips(action: ActionDetail): Pip[] {
    const resource = this.resourceForAction(action);
    if (resource === null) return [];
    return pips(this.resourceMax(resource) ?? 0, resource.spent);
  }

  /** The long rests a spent pool still waits for, when it waits for any. */
  actionRestsLeft(action: ActionDetail): string | null {
    const restsLeft = this.resourceForAction(action)?.restsLeft ?? null;
    if (restsLeft === null) return null;
    return restsLeftLabel(restsLeft, this.t);
  }

  actionUsePipLabel(action: ActionDetail, pip: Pip): string {
    const name = this.resourceForAction(action)?.name ?? '';
    return resourcePipLabel(name, pip, this.t);
  }

  spendActionUse(action: ActionDetail, pip: Pip): void {
    const resource = this.resourceForAction(action);
    if (resource === null) return;
    this.update((sheet) => adjustResource(sheet, resource.ref, pip.change));
  }

  /** A pool has no roll of its own, so its name opens the feature that grants
   *  it instead of a log-only step. */
  showResourceInfo(resource: SheetData['resources'][number]): void {
    this.conditionInfo.set(textInfo(resource.name, this.resourceText(resource)));
  }

  /** Damage on its own. An attack roll decides whether a hit lands; the dice
   *  come after it, so the two are separate presses and separate entries. */
  rollDamage(action: ActionDetail, step: ActionStep): void {
    this.flow().damageRoll(action, step);
  }

  damageForStep(sheet: SheetData, action: ActionDetail, step: ActionStep): string {
    return damageForStep(sheet, action, step);
  }

  /** A reaction row is one button, not a step: the reduction or the reroll is
   *  the whole effect. The sheet logs what the rule produced and never decides
   *  whether the attack hit or what the save's target was. */
  runReaction(action: ActionDetail): void {
    this.flow().reaction(action);
  }

  /** An overridden standard action has no roll of its own: the log names the
   *  activation the effect gave it. */
  runOverride(action: ActionDetail): void {
    this.flow().override(action);
  }

  /** Feet as the weapon prints them, or the spell's own words. */
  rangeLabel(action: ActionDetail): string {
    return rangeText(action, this.t) ?? '—';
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
    const sheet = this.sheet();
    if (sheet === null) return;
    const description = actionText(sheet, action, (message) => this.display(message));
    this.conditionInfo.set(textInfo(this.display(action.name), description));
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
  castSpell(
    spell: SheetSpellContent,
    level: number,
    option: SheetMetamagicContent | null = null,
  ): void {
    const action = this.spellActionFor(spell);
    if (action === null) return;
    const play = spellStep(action, spell.level, level, this.selectedDamageTypeFor(action));
    if (play === null) return;
    this.flow().castWith(play, option);
  }

  castRitual(play: PlayStep): void {
    this.flow().start(play);
  }

  /** Everything a spell row prints and rolls at the level it is listed at. */
  spellRow(spell: SheetSpellContent, level: number): SpellCells {
    const sheet = this.sheet();
    if (sheet === null) return NO_CELLS;
    const casting = this.derived()?.spellcasting ?? [];
    return spellCells(sheet, casting, spell, level, this.flow().damageType, this.t);
  }

  /** The spell's attack or save, rolled from its HIT cell: the row's cast. */
  rollSpellHit(spell: SheetSpellContent, level: number): void {
    this.castSpell(spell, level);
  }

  /** The rolls of the EFFECT cell. */
  spellExtras(cells: SpellCells): SpellExtra[] {
    return spellExtras(cells, this.t);
  }

  spellNotes(spell: SheetSpellContent): string {
    return join(spell.duration, spell.components);
  }

  spellRowKey(spell: SheetSpellContent): string {
    return spellRowKey(spell);
  }

  /** The Metamagic options the character knows, for a spell's cast picker. */
  metamagicsFor(spell: SheetSpellContent): MetamagicOption[] {
    const sheet = this.sheet();
    const action = this.spellActionFor(spell);
    if (sheet === null || action === null) return [];
    return metamagicOptions(sheet, action);
  }

  openMetamagicCast(spell: SheetSpellContent, level: number): void {
    const options = this.metamagicsFor(spell);
    const first = options.find((entry) => entry.affordable) ?? options[0];
    if (first === undefined) return;
    this.metamagicCast.set({ spell, level, ref: first.option.ref, explain: false });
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

  pickedMetamagic(): MetamagicOption | null {
    const picker = this.metamagicCast();
    if (picker === null) return null;
    const options = this.metamagicsFor(picker.spell);
    return options.find((entry) => entry.option.ref === picker.ref) ?? null;
  }

  metamagicSections(option: SheetMetamagicContent): ProseSection[] {
    return proseSections(option.description);
  }

  castChosenMetamagic(): void {
    const picker = this.metamagicCast();
    const picked = this.pickedMetamagic();
    if (picker === null || picked === null || !picked.affordable) return;
    this.castSpell(picker.spell, picker.level, picked.option);
    this.closeMetamagicCast();
  }

  /** The types the spell itself lets the caster pick at cast time. */
  damageTypesFor(spell: SheetSpellContent): string[] {
    return spell.damageTypeChoices ?? [];
  }

  damageTypeName(type: string): string {
    return damageLabel(type, this.t);
  }

  selectedDamageType(spell: SheetSpellContent): string {
    const action = this.spellActionFor(spell);
    if (action === null) return '';
    return this.selectedDamageTypeFor(action) ?? '';
  }

  setDamageType(spell: SheetSpellContent, type: string): void {
    const action = this.spellActionFor(spell);
    if (action === null) return;
    this.flow().chooseDamageType(action.ref, type);
  }

  private selectedDamageTypeFor(action: ActionDetail): string | null {
    return this.flow().damageType(action.ref);
  }

  activeEffectSummary(effect: ActiveEffect): string {
    const sheet = this.sheet();
    if (sheet === null) return '';
    return activeEffectSummary(sheet, effect, this.t);
  }

  // ---- inventory ----

  coinName(kind: CoinKind): string {
    return this.locale.t({ key: `coins.${kind}` });
  }

  chooseCoin(kind: CoinKind): void {
    this.coinKind.set(kind);
    this.shortOfCoins.set(false);
  }

  typeCoinAmount(value: string): void {
    this.coinAmount.set(value);
    this.shortOfCoins.set(false);
  }

  gainCoin(): void {
    const count = this.coinCount();
    if (count === null) return;
    this.update((sheet) => gainCoins(sheet, this.coinKind(), count));
    this.coinAmount.set('');
  }

  spendCoin(): void {
    const sheet = this.sheet();
    const count = this.coinCount();
    if (sheet === null || count === null) return;
    if (spendCoins(sheet, this.coinKind(), count) === null) {
      this.shortOfCoins.set(true);
      return;
    }
    this.update((past) => spendCoins(past, this.coinKind(), count) ?? past);
    this.coinAmount.set('');
  }

  showFeature(feature: SheetFeatureContent): void {
    const sheet = this.sheet();
    if (sheet !== null) {
      this.conditionInfo.set(featureInfo(sheet, feature));
    }
  }

  showItem(row: InventoryRow): void {
    this.conditionInfo.set(textInfo(row.name, row.description));
  }

  /** The row asked about; the sheet cannot add an item back, so it asks. */
  readonly pendingRemoval = signal<string | null>(null);

  askRemoval(row: InventoryRow): void {
    this.pendingRemoval.set(row.ref);
  }

  cancelRemoval(): void {
    this.pendingRemoval.set(null);
  }

  confirmRemoval(row: InventoryRow): void {
    this.pendingRemoval.set(null);
    this.update((sheet) => removeItem(sheet, row.ref));
  }

  toggleEquipped(row: InventoryRow): void {
    void this.store().updateGear((sheet) => toggleEquipped(sheet, row.ref));
  }

  toggleAttuned(row: InventoryRow): void {
    this.update((sheet) => toggleAttuned(sheet, row.ref));
  }

  togglePact(row: InventoryRow): void {
    void this.store().updateGear((sheet) => togglePact(sheet, row.ref));
  }

  /** The box goes back to the count when what was typed changed nothing. */
  setQuantity(row: InventoryRow, box: HTMLInputElement): void {
    this.update((sheet) => setQuantity(sheet, row.ref, box.value));
    const current = this.inventoryRows().find((entry) => entry.ref === row.ref);
    box.value = String(current?.quantity ?? row.quantity);
  }

  /** Writes an item the player typed and carries one of it. */
  protected async newItem(): Promise<void> {
    const created = await writeItem(this.dialog);
    if (created === undefined) return;
    this.update((sheet) => addCreatedItem(sheet, created));
  }

  logTime(entry: CharacterRollLogEntry): string {
    return logTime(entry);
  }

  clearLog(): void {
    this.update((sheet) => clearLog(sheet));
  }

  logLabel(entry: CharacterRollLogEntry): string {
    return logLabel(entry, this.stored);
  }

  logDetail(entry: CharacterRollLogEntry): string | null {
    return logDetail(entry, this.stored);
  }

  constructor() {
    const follow = (event: MediaQueryListEvent): void => this.wide.set(event.matches);
    this.wideQuery?.addEventListener('change', follow);
    inject(DestroyRef).onDestroy(() => this.wideQuery?.removeEventListener('change', follow));

    watch(() => this.rollConfirm()?.nativeElement.focus());
    watch(() => this.settingsClose()?.nativeElement.focus());
    watch(() => this.targetConfirm()?.nativeElement.focus());
    watch(() => this.typeOption()?.nativeElement.focus());
    watch(() => this.workedConfirm()?.nativeElement.focus());
    watch(() => this.replaceConfirm()?.nativeElement.focus());
    watch(() => this.saveConfirm()?.nativeElement.focus());
  }

  ngOnInit(): void {
    // The field initialiser already read the first value; only later
    // navigations (back, forward, a link) need to move the signal.
    this.route.queryParamMap.pipe(skip(1)).subscribe((params) => {
      this.activeView.set(viewOf(params.get('view')));
    });
    this.logClockTimer = setInterval(() => this.logClock.set(Date.now()), 60_000);
    void this.store().load();
  }

  // ---- uses and slots ----

  readonly slotRows = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return [];
    return slotRows(sheet);
  });

  // ---- resources ----
  resourceMax(resource: SheetData['resources'][number]): number | null {
    const sheet = this.sheet();
    if (sheet === null) return null;
    return sheetResourceMax(sheet, resource);
  }

  // ---- turn and rest ----

  /** A fight that ended outside the app leaves the counter where it stopped;
   *  this starts it again without touching anything else. */
  resetTurns(): void {
    this.update((sheet) => resetTurns(sheet));
  }

  /** One boundary, one button: ending the turn starts the next, so both
   *  expiry kinds tick in the same press. There is no party list to advance,
   *  so the counter is the player's own turn number. */
  endTurn(): void {
    finishTurn(this.store(), this.t, Date.now);
  }

  // ---- rests ----

  openShortRest(): void {
    this.hitDice.set({});
    this.restPrompt.set('short');
  }

  openLongRest(): void {
    this.restPrompt.set('long');
  }

  cancelRest(): void {
    this.restPrompt.set(null);
  }

  /** The count asked for one die size, kept within what that size has left. */
  setHitDice(row: HitDicePoolRow, value: string): void {
    const amount = Number(value);
    if (!Number.isFinite(amount)) return;
    const count = Math.max(0, Math.min(row.left, Math.floor(amount)));
    this.hitDice.set({ ...this.hitDice(), [row.sides]: count });
  }

  /** The player named the dice before the rest; the rest still recovers every
   *  resource a short rest recovers, and the dice heal on top of that. */
  confirmShortRest(): void {
    this.restPrompt.set(null);
    // A death save still tumbling is written before the rest, not over it.
    this.stopRoll();
    const count = this.flow().shortRest(this.hitDice());
    this.notice.set(
      this.locale.t({ key: 'sheet.rest.shortDone', values: { count } }),
    );
    this.offerRestChange('short_rest');
  }

  confirmLongRest(): void {
    this.restPrompt.set(null);
    this.stopRoll();
    this.flow().longRest();
    this.notice.set(this.locale.t({ key: 'sheet.rest.longDone' }));
    this.offerRestChange('long_rest');
  }

  /** The features a rest can run. */
  restActions(trigger: RestTrigger): ActionDetail[] {
    const sheet = this.sheet();
    if (sheet === null) return [];
    return restActions(sheet, trigger);
  }

  restActionUsed(action: ActionDetail): boolean {
    const sheet = this.sheet();
    if (sheet === null) return false;
    return restActionUsed(sheet, action);
  }

  runRestAction(action: ActionDetail): void {
    this.update((sheet) => runRestAction(sheet, action));
  }

  // ---- concentration ----
  endConcentration(): void {
    this.update((sheet) => endConcentration(sheet, this.t, Date.now));
  }

  // ---- hit points ----

  setDamage(value: string): void {
    const amount = Number(value);
    if (Number.isFinite(amount) && amount >= 0) this.damageAmount.set(Math.floor(amount));
  }

  takeDamage(): void {
    this.flow().damage(this.damageAmount());
  }

  // ---- conditions and effects ----

  readonly offeredConditions = computed(() => {
    const sheet = this.sheet();
    if (sheet === null) return [];
    return offeredConditions(sheet);
  });

  addCondition(ref: string): void {
    if (ref === '') return;
    this.update((sheet) => addCondition(sheet, ref, this.t, Date.now));
  }

  removeCondition(ref: string): void {
    this.update((sheet) => removeCondition(sheet, ref));
  }

  endEffect(id: number): void {
    this.update((sheet) => endEffect(sheet, id, this.t, Date.now));
  }

  /** The player rolls the save; a failure drops the concentration and the
   *  effect that carried it. */
  rollConcentrationSave(): void {
    this.pendingConcentrationSave()?.roll();
  }

  dismissConcentrationSave(): void {
    this.cancelPrompt(this.pendingConcentrationSave());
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

  rollDeathSave(): void {
    this.flow().deathSave();
  }

  /** The manual buttons move the same counters, so a table that rolled its own
   *  dice records the result without the app deciding it. */
  adjustDeathSave(result: 'success' | 'failure', delta: number): void {
    this.update((sheet) => adjustDeathSave(sheet, result, delta));
  }

  proficiencyBonus(character: SheetData['character']): number {
    return proficiencyBonus(character);
  }

  // ---- advantage ----

  modeLabel(mode: RollMode): string {
    return this.locale.t({ key: `advantage.mode.${mode}` });
  }

  kindLabel(kind: RollKind): string {
    return this.locale.t({ key: `advantage.kind.${kind}` });
  }

  spokenPair(dice: readonly RollDie[]): string {
    return spokenPair(dice, this.t);
  }

  setRollPreference(kind: RollKind, preference: PreferenceChoice): void {
    this.update((sheet) => setRollPreference(sheet, kind, preference));
  }

  rollTool(tool: Ref): void {
    this.flow().toolCheck(tool);
  }

  /** The toggle's empty value is "No skill". */
  pickSkill(value: string): void {
    const pending = this.pendingRoll();
    if (pending === null) return;
    let skill: Ref | null = null;
    if (value !== '') skill = value;
    this.chosenSkill.set(skill);
    this.chosenMode.set(modeWithSkill(pending, skill));
  }

  confirmRoll(): void {
    this.pendingRoll()?.choose(this.chosenMode(), this.chosenSkill());
  }

  cancelRoll(): void {
    this.cancelPrompt(this.pendingRoll());
  }

  // ---- ability checks, saves and initiative ----

  /** A plain ability check is the modifier and nothing else: proficiency
   *  belongs to a save, and a skill carries its own. */
  rollAbilityCheck(ability: AbilityCode): void {
    this.flow().abilityCheck(ability);
  }

  rollSavingThrow(ability: AbilityCode): void {
    this.flow().savingThrow(ability);
  }

  rollSkill(skill: SkillSummary): void {
    this.flow().skillCheck(skill);
  }

  rollInitiative(): void {
    this.flow().initiative();
  }

  // ---- actions and rolls ----

  rollStep(action: ActionDetail, step: ActionStep, slotLevel: number | null = null): void {
    const cast = castAt(action, step, slotLevel, this.selectedDamageTypeFor(action));
    this.flow().start({ action: cast.action, step: cast.step, effects: [] });
  }

  /** The player accepted ending the current concentration in favour of the
   *  pending action's effect. */
  confirmReplace(): void {
    this.pendingReplace()?.confirm();
  }

  cancelReplace(): void {
    this.cancelPrompt(this.pendingReplace());
  }

  confirmTarget(onSelf: boolean): void {
    this.pendingTarget()?.choose(onSelf);
  }

  cancelTarget(): void {
    this.cancelPrompt(this.pendingTarget());
  }

  cancelType(): void {
    this.cancelPrompt(this.pendingType());
  }

  private promptOf<K extends Prompt['kind']>(kind: K): Extract<Prompt, { kind: K }> | null {
    const prompt = this.prompt();
    if (prompt?.kind !== kind) return null;
    return prompt as Extract<Prompt, { kind: K }>;
  }

  /** A cancel only closes the prompt it was pressed on. */
  private cancelPrompt(prompt: Prompt | null): void {
    if (prompt !== null) this.flow().cancel();
  }

  private drawPrompt(prompt: Prompt | null): void {
    if (prompt === this.prompt()) return;
    this.prompt.set(prompt);
    // The roll log already shows what a press with no roll wrote.
    if (prompt?.kind === 'logged') {
      this.flow().cancel();
      return;
    }
    if (prompt?.kind === 'result') {
      const settled = this.heldWrite;
      this.heldWrite = null;
      this.showRoll(prompt.card, settled ?? undefined);
      return;
    }
    this.hideRoll();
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
    this.flow().cancel();
  }

  private hideRoll(): void {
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

  /** Leaving the sheet or closing the window does not wait for the save timer. */
  saveNow(): void {
    // Stopping the tumble may write a death save, so it goes before the flush.
    this.stopRoll();
    void this.store()
      .close(this.t)
      .then((lost) => this.reportLost(lost));
  }

  /** The snack bar outlives the page, which may be gone by now. */
  private reportLost(lost: string | null): void {
    if (lost === null) return;
    this.snackBar.open(lost, this.locale.t({ key: 'sheet.close' }));
  }

  ngOnDestroy(): void {
    this.saveNow();
    if (this.logClockTimer !== null) clearInterval(this.logClockTimer);
  }

  // ---- save ----

  portraitLabel(): string {
    if (this.character()?.image?.src) return this.locale.t({ key: 'portrait.change' });
    return this.locale.t({ key: 'portrait.choose' });
  }

  async choosePortrait(): Promise<void> {
    const src = await this.portraits.pickPortrait();
    if (src === null) return;
    await this.store().setPortrait({ src, altText: this.character()?.image?.altText ?? null });
  }

  removePortrait(): Promise<void> {
    return this.store().setPortrait({ src: null, altText: null });
  }

  changeInspiration(): void {
    this.update(toggleInspiration);
  }

  private update(change: (sheet: SheetData) => SheetData): void {
    this.store().update(change);
  }

  /** A new row keeps the words it was written with and the message behind
   *  them, so a later language switch changes the row rather than the past. */
  private logMessage(
    message: MessageRef,
    kind: CharacterRollLogEntry['kind'],
  ): CharacterRollLogEntry {
    return logMessage(message, kind, this.t, Date.now);
  }

  private appendLogs(
    log: readonly CharacterRollLogEntry[],
    entries: readonly CharacterRollLogEntry[],
  ): CharacterRollLogEntry[] {
    return appendLogs(log, entries, Date.now);
  }
}
