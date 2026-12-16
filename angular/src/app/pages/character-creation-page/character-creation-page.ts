import { Component, OnInit, computed, effect, inject, input, signal } from '@angular/core';
import { MatTabsModule } from '@angular/material/tabs';
import { MatButtonModule } from '@angular/material/button';
import { Router, RouterLink } from '@angular/router';

import { CharacterCreatorAbilities } from '@/components/character-creator-abilities/character-creator-abilities';
import { CharacterCreatorBackground } from '@/components/character-creator-background/character-creator-background';
import { CharacterCreatorClassSelector } from '@/components/character-creator-class-selector/character-creator-class-selector';
import { CharacterCreatorClassFeatures } from '@/components/character-creator-class-features/character-creator-class-features';
import { CharacterCreatorDetails } from '@/components/character-creator-details/character-creator-details';
import { CharacterCreatorEquipment } from '@/components/character-creator-equipment/character-creator-equipment';
import { CharacterCreatorFeatureChoices } from '@/components/character-creator-feature-choices/character-creator-feature-choices';
import { CharacterCreatorGrants } from '@/components/character-creator-grants/character-creator-grants';
import { CharacterCreatorPremade } from '@/components/character-creator-premade/character-creator-premade';
import {
  CharacterCreatorQuickBuild,
  type QuickBuildChoice,
} from '@/components/character-creator-quick-build/character-creator-quick-build';
import { CharacterCreatorRules } from '@/components/character-creator-rules/character-creator-rules';
import { CharacterCreatorSpecies, type SpeciesSelection } from '@/components/character-creator-species/character-creator-species';
import { CharacterCreatorSpells, type SpellSelection } from '@/components/character-creator-spells/character-creator-spells';
import { CharacterCreatorStart, type CreationMode } from '@/components/character-creator-start/character-creator-start';
import { CharacterCreatorSummary } from '@/components/character-creator-summary/character-creator-summary';
import { CharactersService } from '@/characters/characters.service';
import type { MessageKey } from '@/i18n/en';
import { LocaleService } from '../../locale/locale.service';
import {
  CharacterDraftService,
  type CharacterDraft,
} from '@/characters/character-draft.service';
import { abilityScoreProblems, type RandomSource } from '@/characters/abilityScores';
import * as changes from '@/characters/creationChanges';
import type { CreationEdit, EquipmentState } from '@/characters/creationChanges';
import * as reads from '@/characters/creationSources';
import { projectChoices } from '@/characters/creationSync';
import {
  derivedHpMaxForClasses,
  effectiveAbilityScore,
  proficiencyBonusFor,
} from '@/characters/derive';
import { emptyCharacter } from '@/characters/emptyCharacter';
import {
  backgroundPackages,
  classPackages,
  equipmentProblems,
} from '@/characters/equipment';
import {
  featureChoiceProblems,
  featureChoiceProjections,
  type FeatureScope,
} from '@/characters/featureChoices';
import {
  buildGrantPlan,
  grantPlanProblems,
  type GrantSelection,
} from '@/characters/grants';
import { classPrereqText, multiclassRequirementProblems } from '@/characters/multiclass';
import type { MessageRef } from '@/i18n/messages';
import { originFeatPool } from '@/characters/originFeats';
import {
  buildProficiencyPlanFor,
  proficiencyProblems,
} from '@/characters/proficiencies';
import { quickBuildCharacter } from '@/characters/quickBuild';
import {
  buildSpellPlan,
  optionsWithSubclassSpells,
  spellContentProblems,
  spellPlanProblems,
  spellbookPicks,
} from '@/characters/spells';
import {
  ABILITY_CODES,
  type AbilityMethod,
  type Character,
  type CharacterAbility,
  type CharacterBackgroundAsi,
  type CharacterBaseData,
  type CharacterClass,
  type CharacterCondition,
  type CharacterCreationRules,
  type CharacterFeatureChoice,
  type CharacterIdentity,
  type CharacterLanguage,
  type CharacterOriginFeat,
  type CharacterSkill,
  type CharacterTool,
  type ClassChoice,
  type ClassOptions,
  type CreationContent,
  type FeatureDetail,
  type GrantedSpellChoice,
  type OriginChoices,
  type PremadeChoice,
  type SpeciesDetail,
  type SpellChoice,
  type SubclassChoice,
} from '@/models/Character';
import type { AbilityCode, Ref } from '@/models/ContentPack';

@Component({
  selector: 'app-character-creation-page',
  imports: [
    MatTabsModule,
    CharacterCreatorRules,
    CharacterCreatorSummary,
    CharacterCreatorClassSelector,
    CharacterCreatorGrants,
    CharacterCreatorQuickBuild,
    CharacterCreatorPremade,
    CharacterCreatorStart,
    CharacterCreatorBackground,
    CharacterCreatorSpecies,
    CharacterCreatorAbilities,
    CharacterCreatorEquipment,
    CharacterCreatorDetails,
    CharacterCreatorSpells,
    CharacterCreatorFeatureChoices,
    CharacterCreatorClassFeatures,
    MatButtonModule,
    RouterLink,
  ],
  templateUrl: './character-creation-page.html',
  styleUrl: './character-creation-page.scss',
})
export class CharacterCreationPage implements OnInit {
  private readonly characters = inject(CharactersService);
  private readonly drafts = inject(CharacterDraftService);
  private readonly router = inject(Router);
  protected readonly locale = inject(LocaleService);
  private speciesRequest = 0;

  /** The edit route passes the uuid it loaded. A new character has none. */
  readonly uuid = input<string>();

  readonly character = signal<Character>(initialCharacter());
  readonly creationRules = signal<CharacterCreationRules>(initialRules());
  readonly origins = signal<OriginChoices>({ species: [], backgrounds: [] });
  readonly content = signal<CreationContent>(reads.emptyContent());

  /** The pack rows arrive asynchronously; until they do the page shows a
   *  loading state, not "no content is installed". */
  readonly contentLoading = signal(true);
  readonly classes = signal<ClassChoice[]>([]);
  readonly premades = signal<PremadeChoice[]>([]);
  /** Each selected class keeps its own feat, spell and weapon pools. */
  readonly classOptions = signal<Record<string, ClassOptions>>({});
  readonly speciesDetail = signal<SpeciesDetail | null>(null);
  readonly problems = signal<string[]>([]);
  readonly notice = signal<string | null>(null);
  readonly quickBuildNotes = signal<string[]>([]);
  readonly busy = signal(false);
  /** A new character picks a starting point before any of the steps appear. */
  readonly mode = signal<CreationMode | null>(null);
  /** Quick build and premade reveal the steps once they produce a character. */
  readonly hasGenerated = signal(false);
  readonly draft = signal<CharacterDraft | null>(null);

  readonly baseData = computed<CharacterBaseData>(() => {
    const character = this.character();
    return {
      name: character.name,
      imgSrc: character.image.src ?? '',
      imgAltText: character.image.altText ?? '',
    };
  });

  readonly identity = computed(() => {
    const character = this.character();
    const species = this.origins().species.find((entry) => entry.ref === character.species);
    const background = this.origins().backgrounds.find(
      (entry) => entry.ref === character.background,
    );
    const parts: string[] = [];
    if (species !== undefined) parts.push(species.name);
    if (background !== undefined) parts.push(background.name);
    const classParts: string[] = [];
    for (const entry of character.classes) {
      const choice = this.classChoiceFor(entry.class);
      if (choice !== undefined) classParts.push(`${choice.name} ${entry.level}`);
    }
    if (classParts.length > 0) parts.push(classParts.join(' / '));
    return parts.join(' · ');
  });

  readonly totalLevel = computed(() => reads.totalLevel(this.character()));

  /** A feat choice can count its picks by this. */
  readonly proficiencyBonus = computed(() => proficiencyBonusFor(this.totalLevel()));

  /** 2024: the first class die plus CON, then the fixed value for every other
   *  class level, including all levels of a second class. */
  readonly derivedHp = computed(() => {
    const levels: { hitDie: number; level: number }[] = [];
    for (const entry of this.character().classes) {
      const choice = this.classChoiceFor(entry.class);
      if (choice === undefined) return null;
      levels.push({ hitDie: choice.hitDie, level: entry.level });
    }
    return derivedHpMaxForClasses(this.character(), levels);
  });

  readonly backgroundAbilities = computed<AbilityCode[]>(() => {
    const background = this.character().background;
    const detail = this.content().backgrounds.find((entry) => entry.ref === background);
    return detail?.abilities ?? [];
  });

  readonly backgroundDetail = computed(() =>
    this.content().backgrounds.find((entry) => entry.ref === this.character().background),
  );

  readonly backgroundSkills = computed(() => this.backgroundDetail()?.skills ?? []);

  readonly backgroundTools = computed(() => this.backgroundDetail()?.tools ?? []);

  readonly backgroundFeatures = computed(() => this.backgroundDetail()?.features ?? []);

  readonly backgroundLanguages = computed(() => this.backgroundDetail()?.languages ?? []);

  /** The class packages belong to the first class; a second class grants no
   *  starting kit. */
  readonly classPackageChoices = computed(() =>
    classPackages(this.content(), this.character()),
  );

  readonly backgroundPackageChoices = computed(() =>
    backgroundPackages(this.content(), this.character()),
  );

  /** An empty background pool means "an Origin feat of your choice", so the
   *  category list becomes the pool. A feat the species trait already granted
   *  is not offered again. */
  readonly originFeatChoices = computed(() => {
    const taken = new Set(this.speciesOriginFeatRefs());
    const current = this.character().originFeats.find(
      (entry) => entry.origin === 'background',
    )?.feat;
    return originFeatPool(this.backgroundDetail(), this.content().originFeats).filter(
      (feat) => !taken.has(feat.ref) || feat.ref === current,
    );
  });

  readonly backgroundOriginFeatRefs = computed(() =>
    this.character()
      .originFeats.filter((entry) => entry.origin === 'background')
      .map((entry) => entry.feat),
  );

  readonly speciesOriginFeatRefs = computed(() =>
    this.character()
      .originFeats.filter((entry) => entry.origin === 'species')
      .map((entry) => entry.feat),
  );

  readonly subclassChoices = computed(() =>
    this.character()
      .classes.map((entry) => this.subclassChoiceFor(entry))
      .filter((choice): choice is SubclassChoice => choice !== undefined),
  );

  readonly proficiencyPlan = computed(() =>
    buildProficiencyPlanFor(
      this.backgroundDetail(),
      this.character()
        .classes.map((entry) => this.classChoiceFor(entry.class))
        .filter((choice): choice is ClassChoice => choice !== undefined),
      this.subclassChoices(),
    ),
  );

  /** Features whose choices the character must answer. */
  readonly featureScopes = computed<FeatureScope[]>(() =>
    reads.featureScopes(this.context(), this.character()),
  );

  readonly featureWarnings = computed(
    () =>
      featureChoiceProblems(
        this.character(),
        this.featureScopes(),
        (message) => this.locale.t(message),
      ).warnings,
  );

  /** Skills and tools a feature choice owns. The Details step shows them
   *  separately from the class pool instead of calling them unoffered. */
  readonly ownedProficiencies = computed(() =>
    featureChoiceProjections(
      this.character().featureChoices,
      this.featureScopes().map((scope) => scope.feature),
    ),
  );

  readonly grantPlan = computed(() =>
    buildGrantPlan(this.character().classes, this.classes()),
  );

  readonly grantProblems = computed(() =>
    grantPlanProblems(
      this.grantPlan(),
      this.character().grantPicks,
      this.character().asiBonuses,
      true,
      (message) => this.locale.t(message),
    ),
  );

  readonly spellProblems = computed(() => {
    const character = this.character();
    const problems: string[] = [];
    for (const entry of character.classes) {
      const choice = this.classChoiceFor(entry.class);
      if (choice === undefined) continue;
      const subclass = this.subclassChoiceFor(entry);
      const plan = buildSpellPlan(choice, entry.level, subclass);
      problems.push(
        ...spellPlanProblems(
          plan,
          character.spells,
          character.cantrips,
          choice.ref,
          (message) => this.locale.t(message),
        ),
        ...spellContentProblems(
          plan,
          character.spells,
          character.cantrips,
          choice.ref,
          this.spellOptionsFor(entry),
          (message) => this.locale.t(message),
        ),
      );
    }
    return problems;
  });

  readonly subclassProblems = computed(() => {
    const problems: string[] = [];
    for (const entry of this.character().classes) {
      problems.push(
        ...subclassRequirement(
          entry.level,
          this.classChoiceFor(entry.class),
          entry.subclass,
        ),
      );
    }
    return problems;
  });

  readonly abilityScores = computed<Record<AbilityCode, number>>(() => {
    const character = this.character();
    const scores = {} as Record<AbilityCode, number>;
    for (const ability of ABILITY_CODES) {
      scores[ability] = effectiveAbilityScore(character, ability);
    }
    return scores;
  });

  readonly multiclassProblems = computed(() =>
    multiclassRequirementProblems(
      this.character().classes,
      this.classes(),
      this.abilityScores(),
      this.creationRules().obeyMulticlassRequirements,
      (message) => this.locale.t(message),
    ),
  );

  readonly canAddClass = computed(
    () =>
      this.character().classes.length < this.classes().length &&
      this.totalLevel() < 20,
  );

  /** The creation page cannot offer a choice until a pack supplies the rows. */
  readonly hasContent = computed(
    () =>
      this.origins().species.length > 0 &&
      this.origins().backgrounds.length > 0 &&
      this.classes().length > 0,
  );

  /** The edit route has a stored character and skips the starting-point step. */
  readonly isNew = computed(() => {
    const uuid = this.uuid();
    return uuid === undefined || uuid === '';
  });

  readonly choosingMode = computed(
    () => this.isNew() && this.mode() === null,
  );

  /** Step by step shows the tabs at once; the generated modes open them only
   *  after a character exists. */
  readonly showSteps = computed(
    () => !this.isNew() || this.mode() === 'step-by-step' || this.hasGenerated(),
  );

  readonly crumbLabel = computed(() =>
    this.locale.t({
      key: this.uuid() ? 'creation.crumb.edit' : 'creation.crumb.new',
    }),
  );

  draftName(character: Character): string {
    if (character.name !== '') return character.name;
    return this.locale.t({ key: 'creation.draft.unnamed' });
  }

  readonly modeLabel = computed(() => {
    const mode = this.mode();
    if (mode === null) return '';
    return this.locale.t({ key: MODE_LABELS[mode] });
  });

  /** Findings that do not stop a save under the default rules. A player who
   *  wants a rules-clean character turns strict rules on, which blocks them. */
  readonly softFindings = computed(() => [
    ...this.featureWarnings(),
    ...equipmentProblems(
      this.character(),
      this.content(),
      (message) => this.locale.t(message),
    ),
  ]);

  readonly missing = computed(() => {
    const problems = [
      ...missingRequirements(
        this.character(),
        this.creationRules().abilityMethod,
        this.totalLevel(),
        (message) => this.locale.t(message),
      ),
      ...this.subclassProblems(),
      ...proficiencyProblems(
        this.proficiencyPlan(),
        this.character(),
        featureChoiceProjections(this.character().featureChoices),
        (message) => this.locale.t(message),
      ),
      ...this.grantProblems(),
      ...this.spellProblems(),
      ...this.multiclassProblems(),
    ];
    if (this.creationRules().strictRules) {
      problems.push(...this.softFindings());
    }
    return problems;
  });

  /** The button names what the player is about to accept. */
  readonly saveLabel = computed(() => {
    if (this.softFindings().length === 0) {
      return this.locale.t({ key: 'creation.save' });
    }
    return this.locale.t({ key: 'creation.saveUnresolved' });
  });

  readonly saveButtonLabel = computed(() => {
    if (this.busy()) return this.locale.t({ key: 'creation.saving' });
    return this.saveLabel();
  });

  /** The save button is a promise the page can keep: it appears only when the
   *  character has every row the schema requires. */
  readonly canSave = computed(() => this.missing().length === 0);

  constructor() {
    void this.loadChoices();
    effect(() => {
      if (!this.isNew() || !this.hasGenerated()) return;
      const character = this.character();
      const rules = this.creationRules();
      const mode = this.mode() ?? 'step-by-step';
      this.drafts.save({ character, rules, mode, step: 0, updatedAt: Date.now() });
    });
  }

  ngOnInit(): void {
    const uuid = this.uuid();
    if (uuid !== undefined && uuid !== '') {
      void this.loadCharacter(uuid);
      return;
    }
    const draft = this.drafts.load();
    if (draft !== null) this.draft.set(draft);
  }

  resumeDraft(): void {
    const draft = this.draft();
    if (draft === null) return;
    this.character.set(draft.character);
    this.creationRules.set(draft.rules);
    this.mode.set(draft.mode as CreationMode);
    this.hasGenerated.set(true);
    this.draft.set(null);
    this.notice.set(this.locale.t({ key: 'creation.notice.resumed' }));
    void this.loadSpeciesDetail(draft.character.species);
    for (const entry of draft.character.classes) void this.loadClassOptions(entry.class);
  }

  discardDraft(): void {
    this.drafts.clear();
    this.draft.set(null);
  }

  classChoiceFor(ref: string): ClassChoice | undefined {
    return reads.classChoiceFor(this.context(), ref);
  }

  /** The class's features for the choice picker, child features included. */
  featuresForClass(entry: CharacterClass): FeatureDetail[] {
    return reads.featuresForClass(this.context(), this.character(), entry);
  }

  /** The class's own features for the text panel. An option the player chose is
   *  already named by the picker, so it is not printed twice. */
  classTextFor(entry: CharacterClass): FeatureDetail[] {
    return reads.classTextFor(this.context(), entry);
  }

  /** Species traits plus the chosen variant's traits. */
  speciesFeatures(): FeatureDetail[] {
    const species = this.speciesDetail();
    if (species === null) return [];
    const variant = species.variants.find(
      (entry) => entry.ref === this.character().variant,
    );
    return [...species.features, ...(variant?.features ?? [])];
  }

  optionsFor(ref: string): ClassOptions {
    return this.classOptions()[ref] ?? reads.emptyClassOptions();
  }

  /** The classes a row may offer: every class nobody else has chosen. */
  availableClasses(index: number): ClassChoice[] {
    const chosen = new Set(
      this.character()
        .classes.filter((_, at) => at !== index)
        .map((entry) => entry.class),
    );
    return this.classes().filter((entry) => !chosen.has(entry.ref));
  }

  /** Shown once a second class makes the gate relevant. */
  prereqHint(entry: CharacterClass): string | null {
    if (this.character().classes.length < 2) return null;
    const choice = this.classChoiceFor(entry.class);
    if (choice === undefined || choice.multiclassPrereqs.length === 0) return null;
    return this.locale.t({
      key: 'creation.multiclassRequires',
      values: {
        requirement: classPrereqText(choice, (message) => this.locale.t(message)),
      },
    });
  }

  /** A class with no cantrips and no spell slots at this level has no spell
   *  choices, so its section is left out. A subclass can act as the caster
   *  (Eldritch Knight) or grant spells outright, which keeps the section in
   *  place. */
  showsSpells(entry: CharacterClass): boolean {
    const choice = this.classChoiceFor(entry.class);
    if (choice === undefined) return false;
    const subclass = this.subclassChoiceFor(entry);
    const plan = buildSpellPlan(choice, entry.level, subclass);
    return (
      plan.cantripCap > 0 ||
      plan.maxSpellLevel > 0 ||
      this.grantedSpellsAt(entry).length > 0
    );
  }

  /** The class list plus the subclass's own list, so a Fighter/Eldritch Knight
   *  sees its subclass spells beside the class ones. A class whose prepared
   *  pool opens at this level (the 2024 Bard) also sees those classes' lists. */
  spellOptionsFor(entry: CharacterClass): ClassOptions {
    const options = optionsWithSubclassSpells(
      this.optionsFor(entry.class),
      this.subclassChoiceFor(entry),
    );
    return this.withPreparedPool(options, entry);
  }

  /** Adds the spells of every class list the prepared pool opens at this
   *  class level, deduplicated by ref. */
  withPreparedPool(options: ClassOptions, entry: CharacterClass): ClassOptions {
    const pools = (options.preparedPool ?? []).filter((pool) => pool.level <= entry.level);
    if (pools.length === 0) return options;
    const byRef = new Map<string, SpellChoice>();
    for (const spell of options.spells) byRef.set(spell.ref, spell);
    for (const pool of pools) {
      for (const spell of this.optionsFor(pool.classRef).spells) {
        if (!byRef.has(spell.ref)) byRef.set(spell.ref, spell);
      }
    }
    return { ...options, spells: [...byRef.values()] };
  }

  /** The spells a class feature choice may name: any class spell at or below
   *  the class's highest slot, cantrips included. A `spellbook` choice is
   *  narrowed to leveled spells by the picker, because a book holds no cantrip. */
  featureSpellOptionsFor(entry: CharacterClass): SpellChoice[] {
    const choice = this.classChoiceFor(entry.class);
    if (choice === undefined) return [];
    const plan = buildSpellPlan(choice, entry.level, this.subclassChoiceFor(entry));
    const extra = this.featuresForClass(entry)
      .filter((feature) => feature.level === null || feature.level <= entry.level)
      .flatMap((feature) => feature.choices ?? [])
      .reduce((max, featureChoice) => Math.max(max, featureChoice.maxSpellLevel ?? 0), 0);
    return this.spellOptionsFor(entry).spells.filter(
      (spell) => spell.level <= Math.max(plan.maxSpellLevel, extra),
    );
  }

  /** Every installed class's spell list, deduplicated by ref, for a choice
   *  that crosses classes (Magical Secrets). */
  readonly allFeatureSpells = computed(() => {
    const byRef = new Map<string, SpellChoice>();
    for (const choice of this.classes()) {
      for (const spell of this.optionsFor(choice.ref).spells) {
        if (!byRef.has(spell.ref)) byRef.set(spell.ref, spell);
      }
    }
    return [...byRef.values()];
  });

  /** The class's own maximum spell level, the picker's fallback when a choice
   *  names no band. */
  maxSpellLevelFor(entry: CharacterClass): number {
    const choice = this.classChoiceFor(entry.class);
    if (choice === undefined) return 0;
    return buildSpellPlan(choice, entry.level, this.subclassChoiceFor(entry)).maxSpellLevel;
  }

  /** The book the class's picks declare, so the spells step can tell a
   *  prepared spell apart from one the book does not hold. */
  bookSpellsFor(entry: CharacterClass): string[] {
    return spellbookPicks(
      this.character().featureChoices,
      this.featuresForClass(entry),
    );
  }

  /** Spells the chosen subclass grants by this class level. They are always
   *  available, so they sit beside the pickable list rather than in it. */
  grantedSpellsAt(entry: CharacterClass): GrantedSpellChoice[] {
    const subclass = this.subclassChoiceFor(entry);
    if (subclass === undefined) return [];
    return subclass.grantedSpells.filter(
      (spell) => spell.grantLevel === null || spell.grantLevel <= entry.level,
    );
  }

  updateBaseData(baseData: CharacterBaseData): void {
    this.edit(changes.setBaseData(baseData));
  }

  updateName(name: string): void {
    this.updateBaseData({ ...this.baseData(), name });
  }

  updateRules(rules: CharacterCreationRules): void {
    this.creationRules.set(rules);
  }

  chooseMode(mode: CreationMode): void {
    this.mode.set(mode);
  }

  /** Returning to the choice hides the steps until the next mode produces a
   *  character, so the page never shows an empty set of tabs. */
  changeMode(): void {
    this.mode.set(null);
    this.hasGenerated.set(false);
  }

  /** Quick Build and Randomize write the ordinary page state, so every step
   *  below renders the result and save() stays the only write path. */
  async quickBuild(choice: QuickBuildChoice): Promise<void> {
    await this.generateCharacter(choice, undefined);
  }

  async randomize(choice: QuickBuildChoice): Promise<void> {
    await this.generateCharacter(choice, Math.random);
  }

  /** A premade pins the name, class, species, variant and background; the
   *  generator supplies everything else at level 1. */
  async usePremade(premade: PremadeChoice): Promise<void> {
    this.updateName(premade.name);
    await this.generateCharacter(
      {
        classRef: premade.class,
        speciesRef: premade.species,
        backgroundRef: premade.background,
        variantRef: premade.variant,
      },
      undefined,
    );
  }

  private async generateCharacter(
    choice: QuickBuildChoice,
    random: RandomSource | undefined,
  ): Promise<void> {
    if (this.busy()) return;
    const name = this.character().name.trim();
    const problems: string[] = [];
    if (name === '') problems.push(this.locale.t({ key: 'creation.quick.needName' }));
    if (choice.classRef === '') {
      problems.push(this.locale.t({ key: 'creation.quick.needClass' }));
    }
    if (choice.speciesRef === '') {
      problems.push(this.locale.t({ key: 'creation.quick.needSpecies' }));
    }
    if (problems.length > 0) {
      this.problems.set(problems);
      return;
    }

    this.busy.set(true);
    this.problems.set([]);
    this.notice.set(null);
    this.quickBuildNotes.set([]);
    try {
      const options = await this.ensureClassOptions(choice.classRef);
      const species = await this.loadSpeciesDetail(choice.speciesRef);
      const result = quickBuildCharacter(
        {
          uuid: this.character().uuid,
          name,
          classRef: choice.classRef,
          speciesRef: choice.speciesRef,
          backgroundRef: choice.backgroundRef,
          variantRef: choice.variantRef,
          random,
        },
        {
          classes: this.classes(),
          content: this.content(),
          options,
          species,
        },
        (message) => this.locale.t(message),
      );
      if (result === null) {
        this.problems.set([
          this.locale.t({
            key: 'creation.quick.noClass',
            values: { ref: choice.classRef },
          }),
        ]);
        return;
      }
      this.character.set(
        projectChoices(result.character, result.character.featureChoices, this.context()),
      );
      this.creationRules.update((rules) => ({ ...rules, abilityMethod: 'standard' }));
      this.hasGenerated.set(true);
      this.quickBuildNotes.set(result.notes);
      let message = this.locale.t({ key: 'creation.quick.rolled' });
      if (random === undefined) message = this.locale.t({ key: 'creation.quick.built' });
      this.notice.set(message);
    } catch (error) {
      this.problems.set([errorMessage(error, this.locale.t({ key: 'error.characterOperation' }))]);
    } finally {
      this.busy.set(false);
    }
  }

  /** The class pools arrive after a class is chosen, so Quick Build reads them
   *  before it can fill the grants. */
  private async ensureClassOptions(ref: string): Promise<ClassOptions> {
    const cached = this.classOptions()[ref];
    if (cached !== undefined) return cached;
    const options = await this.characters.listClassOptions(ref);
    this.classOptions.update((all) => ({ ...all, [ref]: options }));
    return options;
  }

  updateAbilities(abilities: CharacterAbility[]): void {
    this.edit(changes.setAbilities(abilities));
  }

  updateAbilityMethod(abilityMethod: AbilityMethod): void {
    this.creationRules.update((rules) => ({ ...rules, abilityMethod }));
  }

  updateSpecies(selection: SpeciesSelection): void {
    this.edit(changes.setSpecies(selection.species, selection.variant));
    void this.loadSpeciesDetail(selection.species);
  }

  updateBackground(background: string): void {
    this.edit(changes.setBackground(background));
  }

  addClass(): void {
    this.edit(changes.addClass());
  }

  chooseFirstClass(choice: ClassChoice | null): void {
    if (choice === null) return;
    this.edit(changes.chooseFirstClass(choice.ref));
  }

  removeClassAt(index: number): void {
    this.edit(changes.removeClass(index));
  }

  updateClassAt(index: number, choice: ClassChoice | null): void {
    this.edit(changes.setClass(index, choice?.ref ?? null));
  }

  updateSubclassAt(index: number, subclass: string | null): void {
    this.edit(changes.setSubclass(index, subclass));
  }

  updateClassLevelAt(index: number, value: number | string): void {
    this.edit(changes.setClassLevel(index, Number(value)));
  }

  updateGrants(selection: GrantSelection): void {
    this.edit(changes.setGrants(selection));
  }

  updateSpells(selection: SpellSelection): void {
    this.edit(changes.setSpells(selection));
  }

  updateBackgroundAsi(backgroundAsi: CharacterBackgroundAsi[]): void {
    this.edit(changes.setBackgroundAsi(backgroundAsi));
  }

  updateOriginFeats(originFeats: CharacterOriginFeat[]): void {
    this.edit(changes.setOriginFeats(originFeats));
  }

  updateFeatureChoices(featureChoices: CharacterFeatureChoice[]): void {
    this.edit(changes.setFeatureChoices(featureChoices));
  }

  updateSkills(skills: CharacterSkill[]): void {
    this.edit(changes.setDetails({ skills }));
  }

  updateTools(tools: CharacterTool[]): void {
    this.edit(changes.setDetails({ tools }));
  }

  updateEquipment(state: EquipmentState): void {
    this.edit(changes.setEquipment(state));
  }

  updateCustomEquipment(allowCustomEquipment: boolean): void {
    this.creationRules.update((rules) => ({ ...rules, allowCustomEquipment }));
    this.character.update((character) => ({
      ...character,
      rules: { ...character.rules, allowCustomEquipment },
    }));
  }

  /** The player wrote an item in the equipment step. It joins the catalogue and
   *  the carried list, so the step shows it without a reload of the page. The
   *  content read is refreshed because the list is drawn from it, not from the
   *  character. */
  protected addCreatedItem(ref: Ref): void {
    this.edit(changes.addCreatedItem(ref));
    void this.refreshContent();
  }

  private async refreshContent(): Promise<void> {
    try {
      this.content.set(await this.characters.listCreationContent());
    } catch (error) {
      this.problems.set([
        errorMessage(error, this.locale.t({ key: 'error.characterOperation' })),
      ]);
    }
  }

  updateLanguages(languages: CharacterLanguage[]): void {
    this.edit(changes.setDetails({ languages }));
  }

  updateIdentity(identity: CharacterIdentity): void {
    this.edit(changes.setDetails({ identity }));
  }

  updateConditions(conditions: CharacterCondition[]): void {
    this.edit(changes.setDetails({ conditions }));
  }

  protected featFeatures(): FeatureDetail[] {
    return reads.featFeatures(this.context(), this.character());
  }

  subclassChoiceFor(entry: CharacterClass): SubclassChoice | undefined {
    return reads.subclassChoiceFor(this.context(), entry);
  }

  private context(): reads.CreationContext {
    return {
      classes: this.classes(),
      content: this.content(),
      classOptions: this.classOptions(),
      speciesDetail: this.speciesDetail(),
      isNew: this.isNew(),
    };
  }

  /** A class that was not there before brings its own pools. */
  private edit(change: CreationEdit): void {
    const before = new Set(this.character().classes.map((entry) => entry.class));
    this.character.update((character) => change(character, this.context()));
    for (const entry of this.character().classes) {
      if (!before.has(entry.class)) void this.loadClassOptions(entry.class);
    }
  }

  async save(): Promise<void> {
    const character = this.character();
    const problems = this.missing();
    if (problems.length > 0) {
      this.problems.set(
        problems.map((problem) =>
          this.locale.t({
            key: 'creation.problem.stillNeeded',
            values: { problem },
          }),
        ),
      );
      return;
    }

    this.busy.set(true);
    this.problems.set([]);
    this.notice.set(null);
    try {
      const toSave = withRules(character, this.creationRules());
      const uuid = await this.characters.save(toSave);
      this.character.set({ ...toSave, uuid });
      this.drafts.clear();
      this.draft.set(null);
      // Saved is not the end of the job: the sheet is where the character is
      // read next, so every save lands there, a new one and an edit alike.
      await this.router.navigate(['/characters', uuid, 'sheet']);
      return;
    } catch (error) {
      this.problems.set([errorMessage(error, this.locale.t({ key: 'error.characterOperation' }))]);
    } finally {
      this.busy.set(false);
    }
  }

  private async loadChoices(): Promise<void> {
    try {
      const [origins, classes, content, premades] = await Promise.all([
        this.characters.listOrigins(),
        this.characters.listClasses(),
        this.characters.listCreationContent(),
        this.characters.listPremades(),
      ]);
      this.origins.set(origins);
      this.classes.set(classes);
      this.content.set(content);
      this.premades.set(premades);
    } catch (error) {
      this.problems.set([errorMessage(error, this.locale.t({ key: 'error.characterOperation' }))]);
    } finally {
      this.contentLoading.set(false);
    }
  }

  private async loadCharacter(uuid: string): Promise<void> {
    try {
      const saved = await this.characters.load(uuid);
      if (saved === null) {
        this.problems.set([
          this.locale.t({
            key: 'creation.problem.noCharacter',
            values: { uuid },
          }),
        ]);
        return;
      }
      this.character.set(saved);
      this.creationRules.set(rulesOf(saved));
      void this.loadSpeciesDetail(saved.species);
      for (const entry of saved.classes) {
        void this.loadClassOptions(entry.class);
      }
    } catch (error) {
      this.problems.set([errorMessage(error, this.locale.t({ key: 'error.characterOperation' }))]);
    }
  }

  /** The class's feat and weapon pools arrive after the class is chosen. A
   *  slow answer for a class no longer selected is discarded. */
  private async loadClassOptions(ref: string): Promise<void> {
    try {
      const options = await this.characters.listClassOptions(ref);
      if (!this.character().classes.some((entry) => entry.class === ref)) return;
      this.classOptions.update((all) => ({ ...all, [ref]: options }));
    } catch (error) {
      if (!this.character().classes.some((entry) => entry.class === ref)) return;
      this.classOptions.update((all) => ({ ...all, [ref]: reads.emptyClassOptions() }));
      this.problems.set([errorMessage(error, this.locale.t({ key: 'error.characterOperation' }))]);
    }
  }

  /** The traits are read after the choice, not with the page. A slow answer for
   *  an earlier choice must not replace the current one. */
  private async loadSpeciesDetail(ref: string): Promise<SpeciesDetail | null> {
    const request = this.speciesRequest + 1;
    this.speciesRequest = request;
    if (ref === '') {
      this.speciesDetail.set(null);
      return null;
    }
    try {
      const detail = await this.characters.getSpeciesDetail(ref);
      if (request !== this.speciesRequest) return null;
      this.speciesDetail.set(detail);
      return detail;
    } catch (error) {
      if (request !== this.speciesRequest) return null;
      this.speciesDetail.set(null);
      this.problems.set([errorMessage(error, this.locale.t({ key: 'error.characterOperation' }))]);
      return null;
    }
  }
}

function initialRules(): CharacterCreationRules {
  return {
    levelingType: 'xp',
    hpType: 'fixed',
    ignoreCoinWeight: true,
    obeyMulticlassRequirements: false,
    abilityMethod: 'manual',
    strictRules: false,
    allowCustomEquipment: false,
  };
}

const MODE_LABELS: Record<CreationMode, MessageKey> = {
  'step-by-step': 'creation.mode.step',
  'quick-build': 'creation.mode.quick',
  premade: 'creation.mode.premade',
};

/** A new character: the placeholder image the creator has always shown, six
 *  ability rows and empty lists for every step that has not run yet. */
function initialCharacter(): Character {
  return emptyCharacter(crypto.randomUUID());
}

/** The rules screen carries the levelling choice; the character stores it as
 *  an XP total, with NULL meaning milestone. */
function withRules(character: Character, rules: CharacterCreationRules): Character {
  return {
    ...character,
    rules: {
      hpType: rules.hpType,
      hpRollL1: rules.hpRollL1 ?? null,
      ignoreCoinWeight: rules.ignoreCoinWeight,
      obeyMulticlassRequirements: rules.obeyMulticlassRequirements,
      abilityMethod: rules.abilityMethod,
      strictRules: rules.strictRules,
      allowCustomEquipment: rules.allowCustomEquipment,
      armourClassOverride: rules.armourClassOverride ?? null,
      speedOverride: rules.speedOverride ?? null,
    },
    experiencePoints: rules.levelingType === 'xp' ? (character.experiencePoints ?? 0) : null,
  };
}

function rulesOf(character: Character): CharacterCreationRules {
  return {
    levelingType: character.experiencePoints === null ? 'milestone' : 'xp',
    hpType: character.rules.hpType,
    hpRollL1: character.rules.hpRollL1 ?? undefined,
    ignoreCoinWeight: character.rules.ignoreCoinWeight,
    obeyMulticlassRequirements: character.rules.obeyMulticlassRequirements,
    abilityMethod: character.rules.abilityMethod,
    strictRules: character.rules.strictRules,
    allowCustomEquipment: character.rules.allowCustomEquipment,
    armourClassOverride: character.rules.armourClassOverride ?? undefined,
    speedOverride: character.rules.speedOverride ?? undefined,
  };
}

type Translate = (message: MessageRef) => string;

function missingRequirements(
  character: Character,
  method: AbilityMethod,
  totalLevel: number,
  t: Translate,
): string[] {
  const problems: string[] = [];
  if (character.name.trim() === '') problems.push(t({ key: 'problem.missing.name' }));
  if (character.species.trim() === '') problems.push(t({ key: 'problem.missing.species' }));
  if (character.background.trim() === '') {
    problems.push(t({ key: 'problem.missing.background' }));
  }
  if (character.classes.length === 0) problems.push(t({ key: 'problem.missing.class' }));
  if (totalLevel > 20) problems.push(t({ key: 'problem.missing.totalLevel' }));
  if (!legalBackgroundAsi(character.backgroundAsi)) {
    problems.push(t({ key: 'problem.missing.backgroundAsi' }));
  }
  problems.push(...abilityScoreProblems(character, method, t));
  return problems;
}

/** The 2024 shapes: +2/+1 on two different abilities, or +1/+1/+1 on three. */
function legalBackgroundAsi(rows: readonly CharacterBackgroundAsi[]): boolean {
  const abilities = new Set(rows.map((row) => row.ability));
  if (abilities.size !== rows.length) return false;
  if (rows.length === 2) {
    return rows.some((row) => row.bonus === 2) && rows.some((row) => row.bonus === 1);
  }
  if (rows.length === 3) return rows.every((row) => row.bonus === 1);
  return false;
}

/** A class that has opened its subclass by this level requires one. */
function subclassRequirement(
  level: number,
  classChoice: ClassChoice | undefined,
  subclass: string | null,
): string[] {
  if (classChoice === undefined || classChoice.subclasses.length === 0) return [];
  const unlock = Math.min(...classChoice.subclasses.map((entry) => entry.unlockLevel));
  if (level >= unlock && subclass === null) return ['a subclass'];
  return [];
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error) return error.message;
  return fallback;
}
