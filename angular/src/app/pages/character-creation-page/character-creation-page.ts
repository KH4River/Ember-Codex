import { Component, OnInit, computed, effect, inject, input, signal } from '@angular/core';
import { MatTabsModule } from '@angular/material/tabs';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';

import { CharacterCreatorAbilities } from '@/components/character-creator-abilities/character-creator-abilities';
import { CharacterCreatorBackground } from '@/components/character-creator-background/character-creator-background';
import { CharacterCreatorClassSelector } from '@/components/character-creator-class-selector/character-creator-class-selector';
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
import {
  CharacterDraftService,
  type CharacterDraft,
} from '@/characters/character-draft.service';
import { abilityScoreProblems, type RandomSource } from '@/characters/abilityScores';
import {
  abilityModifier,
  applyClassSavingThrows,
  derivedHpMaxForClasses,
  effectiveAbilityScore,
} from '@/characters/derive';
import { emptyCharacter } from '@/characters/emptyCharacter';
import {
  featureChoiceProblems,
  featureChoiceProjections,
  type FeatureScope,
} from '@/characters/featureChoices';
import {
  buildGrantPlan,
  grantPlanProblems,
  syncGrants,
  type GrantSelection,
} from '@/characters/grants';
import { classPrereqText, multiclassRequirementProblems } from '@/characters/multiclass';
import { originFeatPool } from '@/characters/originFeats';
import {
  buildProficiencyPlanFor,
  proficiencyProblems,
  syncProficiencies,
} from '@/characters/proficiencies';
import { quickBuildCharacter } from '@/characters/quickBuild';
import {
  buildSpellPlan,
  optionsWithSubclassSpells,
  spellContentProblems,
  spellPlanProblems,
  spellcastingAbilityFor,
  syncSpells,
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
  type CharacterItem,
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
  type SubclassChoice,
} from '@/models/Character';
import type { AbilityCode } from '@/models/ContentPack';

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
    MatButtonModule,
    RouterLink,
  ],
  templateUrl: './character-creation-page.html',
  styleUrl: './character-creation-page.scss',
})
export class CharacterCreationPage implements OnInit {
  private readonly characters = inject(CharactersService);
  private readonly drafts = inject(CharacterDraftService);
  private speciesRequest = 0;

  /** The edit route passes the uuid it loaded. A new character has none. */
  readonly uuid = input<string>();

  readonly character = signal<Character>(initialCharacter());
  readonly creationRules = signal<CharacterCreationRules>(initialRules());
  readonly origins = signal<OriginChoices>({ species: [], backgrounds: [] });
  readonly content = signal<CreationContent>(emptyContent());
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

  readonly totalLevel = computed(() =>
    this.character().classes.reduce((sum, entry) => sum + entry.level, 0),
  );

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

  /** An empty background pool means "an Origin feat of your choice", so the
   *  category list becomes the pool. */
  readonly originFeatChoices = computed(() =>
    originFeatPool(this.backgroundDetail(), this.content().originFeats),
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

  /** Features whose choices the character must answer. A class feature's scope
   *  is its class level; a species or background feature uses the character's
   *  total level. */
  readonly featureScopes = computed<FeatureScope[]>(() => {
    const character = this.character();
    const totalLevel = this.totalLevel();
    const scopes: FeatureScope[] = [];
    for (const entry of character.classes) {
      const choice = this.classChoiceFor(entry.class);
      if (choice === undefined) continue;
      for (const feature of choice.features ?? []) {
        scopes.push({ feature, level: entry.level });
      }
      const subclass = this.subclassChoiceFor(entry);
      for (const feature of subclass?.features ?? []) {
        scopes.push({ feature, level: entry.level });
      }
    }
    const species = this.speciesDetail();
    for (const feature of species?.features ?? []) {
      scopes.push({ feature, level: totalLevel });
    }
    const variant = species?.variants.find((entry) => entry.ref === character.variant);
    for (const feature of variant?.features ?? []) {
      scopes.push({ feature, level: totalLevel });
    }
    for (const feature of this.backgroundDetail()?.features ?? []) {
      scopes.push({ feature, level: totalLevel });
    }
    return scopes;
  });

  readonly featureWarnings = computed(
    () => featureChoiceProblems(this.character(), this.featureScopes()).warnings,
  );

  readonly grantPlan = computed(() =>
    buildGrantPlan(this.character().classes, this.classes()),
  );

  readonly grantProblems = computed(() =>
    grantPlanProblems(
      this.grantPlan(),
      this.character().grantPicks,
      this.character().asiBonuses,
    ),
  );

  readonly spellProblems = computed(() => {
    const character = this.character();
    const problems: string[] = [];
    for (const entry of character.classes) {
      const choice = this.classChoiceFor(entry.class);
      if (choice === undefined) continue;
      const subclass = this.subclassChoiceFor(entry);
      const plan = buildSpellPlan(
        choice,
        entry.level,
        this.castingModifierFor(character, choice, subclass),
        subclass,
      );
      problems.push(
        ...spellPlanProblems(plan, character.spells, character.cantrips, choice.ref),
        ...spellContentProblems(
          plan,
          character.spells,
          character.cantrips,
          choice.ref,
          this.spellOptionsFor(entry),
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

  readonly modeLabel = computed(() => {
    const mode = this.mode();
    if (mode === null) return '';
    return MODE_LABELS[mode];
  });

  readonly missing = computed(() => {
    const problems = [
      ...missingRequirements(
        this.character(),
        this.creationRules().abilityMethod,
        this.totalLevel(),
      ),
      ...this.subclassProblems(),
      ...proficiencyProblems(this.proficiencyPlan(), this.character()),
      ...this.grantProblems(),
      ...this.spellProblems(),
      ...this.multiclassProblems(),
    ];
    if (this.creationRules().strictRules) problems.push(...this.featureWarnings());
    return problems;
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
    this.notice.set('Resumed the unfinished character.');
    void this.loadSpeciesDetail(draft.character.species);
    for (const entry of draft.character.classes) void this.loadClassOptions(entry.class);
  }

  discardDraft(): void {
    this.drafts.clear();
    this.draft.set(null);
  }

  classChoiceFor(ref: string): ClassChoice | undefined {
    return this.classes().find((entry) => entry.ref === ref);
  }

  /** The class's and its chosen subclass's features, for the choice picker. */
  featuresForClass(entry: CharacterClass): FeatureDetail[] {
    const choice = this.classChoiceFor(entry.class);
    if (choice === undefined) return [];
    const subclass = this.subclassChoiceFor(entry);
    return [...(choice.features ?? []), ...(subclass?.features ?? [])];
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
    return this.classOptions()[ref] ?? emptyClassOptions();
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
    return `Multiclassing requires ${classPrereqText(choice)}.`;
  }

  castingModifierForEntry(entry: CharacterClass): number {
    const choice = this.classChoiceFor(entry.class);
    if (choice === undefined) return 0;
    return this.castingModifierFor(
      this.character(),
      choice,
      this.subclassChoiceFor(entry),
    );
  }

  /** A class with no cantrips and no spell slots at this level has no spell
   *  choices, so its section is left out. A subclass can act as the caster
   *  (Eldritch Knight) or grant spells outright, which keeps the section in
   *  place. */
  showsSpells(entry: CharacterClass): boolean {
    const choice = this.classChoiceFor(entry.class);
    if (choice === undefined) return false;
    const subclass = this.subclassChoiceFor(entry);
    const plan = buildSpellPlan(
      choice,
      entry.level,
      this.castingModifierFor(this.character(), choice, subclass),
      subclass,
    );
    return (
      plan.cantripCap > 0 ||
      plan.maxSpellLevel > 0 ||
      this.grantedSpellsAt(entry).length > 0
    );
  }

  /** The class list plus the subclass's own list, so a Fighter/Eldritch Knight
   *  sees its subclass spells beside the class ones. */
  spellOptionsFor(entry: CharacterClass): ClassOptions {
    return optionsWithSubclassSpells(
      this.optionsFor(entry.class),
      this.subclassChoiceFor(entry),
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
    this.character.update((character) => ({
      ...character,
      name: baseData.name,
      image: { src: baseData.imgSrc, altText: baseData.imgAltText },
    }));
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
    if (name === '') problems.push('still needed: a name');
    if (choice.classRef === '') problems.push('still needed: a class');
    if (choice.speciesRef === '') problems.push('still needed: a species');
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
        },
      );
      if (result === null) {
        this.problems.set([
          `no installed class matches "${choice.classRef}"; install its pack first`,
        ]);
        return;
      }
      this.character.set(result.character);
      this.creationRules.update((rules) => ({ ...rules, abilityMethod: 'standard' }));
      this.hasGenerated.set(true);
      this.quickBuildNotes.set(result.notes);
      let message = 'Rolled a character to review.';
      if (random === undefined) message = 'Built a character to review.';
      this.notice.set(message);
      void this.loadSpeciesDetail(choice.speciesRef);
    } catch (error) {
      this.problems.set([errorMessage(error)]);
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
    this.character.update((character) =>
      this.recalculateForCreation({ ...character, abilities }),
    );
  }

  updateAbilityMethod(abilityMethod: AbilityMethod): void {
    this.creationRules.update((rules) => ({ ...rules, abilityMethod }));
  }

  updateSpecies(selection: SpeciesSelection): void {
    this.character.update((character) => ({
      ...character,
      species: selection.species,
      variant: selection.variant,
    }));
    void this.loadSpeciesDetail(selection.species);
  }

  updateBackground(background: string): void {
    this.character.update((character) => {
      const backgroundChanged = character.background !== background;
      const next = {
        ...character,
        background,
        // The pools belong to the background, so a stale pick would name an
        // ability or feat the new background does not offer.
        backgroundAsi: backgroundChanged ? [] : character.backgroundAsi,
        originFeats: backgroundChanged ? [] : character.originFeats,
      };
      return this.recalculateForCreation(this.withSyncedProficiencies(next));
    });
  }

  addClass(): void {
    if (this.totalLevel() >= 20) return;
    const chosen = new Set(this.character().classes.map((entry) => entry.class));
    const next = this.classes().find((entry) => !chosen.has(entry.ref));
    if (next === undefined) return;
    this.appendClass(next.ref);
  }

  /** The first class has no row yet, so the selector's change event is the
   *  only way in. */
  chooseFirstClass(choice: ClassChoice | null): void {
    if (choice === null) return;
    if (this.character().classes.length > 0) return;
    this.appendClass(choice.ref);
  }

  private appendClass(ref: string): void {
    this.character.update((character) => {
      const withClass: Character = {
        ...character,
        classes: [...character.classes, { class: ref, level: 1, subclass: null }],
      };
      return this.recalculateForCreation(this.withSyncedAll(withClass));
    });
    void this.loadClassOptions(ref);
  }

  removeClassAt(index: number): void {
    this.character.update((character) => this.withoutClassAt(character, index));
  }

  updateClassAt(index: number, choice: ClassChoice | null): void {
    if (choice === null) {
      this.removeClassAt(index);
      return;
    }
    const current = this.character().classes[index];
    if (current === undefined || current.class === choice.ref) return;
    const taken = this.character()
      .classes.some((entry, at) => at !== index && entry.class === choice.ref);
    if (taken) return;

    const oldClass = current.class;
    this.character.update((character) => {
      const classes = character.classes.map((entry, at) =>
        at === index
          ? { class: choice.ref, level: entry.level, subclass: null }
          : entry,
      );
      const next: Character = {
        ...character,
        classes,
        // A new class brings its own choices, so nothing keyed to the old one
        // can survive the change.
        grantPicks: character.grantPicks.filter((entry) => entry.class !== oldClass),
        asiBonuses: character.asiBonuses.filter((entry) => entry.class !== oldClass),
        spells: character.spells.filter((entry) => entry.class !== oldClass),
        cantrips: character.cantrips.filter((entry) => entry.class !== oldClass),
      };
      return this.recalculateForCreation(this.withSyncedAll(next));
    });
    void this.loadClassOptions(choice.ref);
  }

  updateSubclassAt(index: number, subclass: string | null): void {
    const current = this.character().classes[index];
    if (current === undefined) return;
    const choice = this.classChoiceFor(current.class);
    const picked = choice?.subclasses.find((entry) => entry.ref === subclass);
    if (picked !== undefined && picked.unlockLevel > current.level) return;

    this.character.update((character) => {
      const classes = character.classes.map((entry, at) =>
        at === index ? { ...entry, subclass } : entry,
      );
      // A subclass can bring proficiencies and its own spell progression.
      return this.withSyncedAll({ ...character, classes });
    });
  }

  updateClassLevelAt(index: number, value: number | string): void {
    const level = Number(value);
    const current = this.character().classes[index];
    if (current === undefined) return;
    if (!Number.isInteger(level) || level < 1 || level > 20) return;
    if (this.totalLevel() - current.level + level > 20) return;

    const choice = this.classChoiceFor(current.class);
    const picked = choice?.subclasses.find((entry) => entry.ref === current.subclass);
    const subclass = picked !== undefined && picked.unlockLevel <= level ? picked.ref : null;

    this.character.update((character) => {
      const classes = character.classes.map((entry, at) =>
        at === index ? { ...entry, level, subclass } : entry,
      );
      return this.recalculateForCreation(this.withSyncedAll({ ...character, classes }));
    });
  }

  updateGrants(selection: GrantSelection): void {
    this.character.update((character) =>
      this.recalculateForCreation({ ...character, ...selection }),
    );
  }

  updateSpells(selection: SpellSelection): void {
    this.character.update((character) => ({ ...character, ...selection }));
  }

  updateBackgroundAsi(backgroundAsi: CharacterBackgroundAsi[]): void {
    this.character.update((character) =>
      this.recalculateForCreation({ ...character, backgroundAsi }),
    );
  }

  updateOriginFeats(originFeats: CharacterOriginFeat[]): void {
    this.character.update((character) => ({ ...character, originFeats }));
  }

  updateFeatureChoices(featureChoices: CharacterFeatureChoice[]): void {
    this.character.update((character) =>
      this.withFeatureProjections({ ...character, featureChoices }),
    );
  }

  /** A feature choice also writes the projection the sheet reads. The choice
   *  row remains the source of truth for which feature granted it. */
  private withFeatureProjections(character: Character): Character {
    const projected = featureChoiceProjections(character.featureChoices);
    const skills = mergeSkills(character.skills, projected.skills);
    const tools = mergeTools(character.tools, projected.tools);
    const languages = mergeLanguages(character.languages, projected.languages);
    const originFeats = mergeOriginFeats(character.originFeats, projected.originFeats);
    return { ...character, skills, tools, languages, originFeats };
  }

  updateSkills(skills: CharacterSkill[]): void {
    this.character.update((character) => ({ ...character, skills }));
  }

  updateTools(tools: CharacterTool[]): void {
    this.character.update((character) => ({ ...character, tools }));
  }

  updateItems(items: CharacterItem[]): void {
    this.character.update((character) => ({ ...character, items }));
  }

  updateLanguages(languages: CharacterLanguage[]): void {
    this.character.update((character) => ({ ...character, languages }));
  }

  updateIdentity(identity: CharacterIdentity): void {
    this.character.update((character) => ({ ...character, identity }));
  }

  updateConditions(conditions: CharacterCondition[]): void {
    this.character.update((character) => ({ ...character, conditions }));
  }

  /** Hit points belong to the classes, so only a new character follows a change
   *  to CON or a class level. Recomputing a stored character would silently
   *  heal it. */
  private recalculateForCreation(character: Character): Character {
    const uuid = this.uuid();
    if (uuid !== undefined && uuid !== '') return character;
    return this.withDerivedHp(character);
  }

  private withDerivedHp(character: Character): Character {
    const levels: { hitDie: number; level: number }[] = [];
    for (const entry of character.classes) {
      const choice = this.classChoiceFor(entry.class);
      if (choice === undefined) return character;
      levels.push({ hitDie: choice.hitDie, level: entry.level });
    }
    const max = derivedHpMaxForClasses(character, levels);
    if (max === null) return character;
    return { ...character, hp: { max, current: max, temp: character.hp.temp } };
  }

  /** A class change rewrites saving throws, grants, spells and proficiencies
   *  together, because each reads from the class list. */
  private withSyncedAll(character: Character): Character {
    return this.withSyncedGrants(
      this.withSyncedSpells(
        this.withSyncedProficiencies(this.withClassSavingThrows(character)),
      ),
    );
  }

  private withoutClassAt(character: Character, index: number): Character {
    const removed = character.classes[index];
    if (removed === undefined) return character;
    const classes = character.classes.filter((_, at) => at !== index);
    const next: Character = {
      ...character,
      classes,
      grantPicks: character.grantPicks.filter((entry) => entry.class !== removed.class),
      asiBonuses: character.asiBonuses.filter((entry) => entry.class !== removed.class),
      spells: character.spells.filter((entry) => entry.class !== removed.class),
      cantrips: character.cantrips.filter((entry) => entry.class !== removed.class),
    };
    return this.recalculateForCreation(this.withSyncedAll(next));
  }

  /** The first class grants its saving throws; later classes do not. Removing
   *  the first class therefore hands them to the next one. */
  private withClassSavingThrows(character: Character): Character {
    const first = character.classes[0];
    if (first === undefined) {
      return {
        ...character,
        abilities: character.abilities.map((ability) => ({
          ...ability,
          proficient: false,
        })),
      };
    }
    const choice = this.classChoiceFor(first.class);
    if (choice === undefined) return character;
    return {
      ...character,
      abilities: applyClassSavingThrows(character.abilities, choice.savingThrows),
    };
  }

  /** Keep only the picks every class and level still opens. Legal choices
   *  survive, and an ability bonus goes with the pick that held it. */
  private withSyncedGrants(character: Character): Character {
    const plan = buildGrantPlan(character.classes, this.classes());
    const synced = syncGrants(plan, character.grantPicks, character.asiBonuses);
    return { ...character, ...synced };
  }

  /** Keep only the spells each class's level still allows. If that class's
   *  spell list has not arrived yet, its rows are left for validation rather
   *  than wiped. */
  private withSyncedSpells(character: Character): Character {
    let next = character;
    for (const entry of character.classes) {
      const choice = this.classChoiceFor(entry.class);
      const options = this.classOptions()[entry.class];
      if (choice === undefined || options === undefined) continue;
      const subclass = this.subclassChoiceFor(entry);
      const spellOptions = optionsWithSubclassSpells(options, subclass);
      if (spellOptions.spells.length === 0) continue;
      const plan = buildSpellPlan(
        choice,
        entry.level,
        this.castingModifierFor(next, choice, subclass),
        subclass,
      );
      const synced = syncSpells(
        plan,
        spellOptions,
        next.spells,
        next.cantrips,
        choice.ref,
      );
      next = { ...next, ...synced };
    }
    return next;
  }

  private castingModifierFor(
    character: Character,
    choice: ClassChoice,
    subclass: SubclassChoice | undefined,
  ): number {
    const ability = spellcastingAbilityFor(choice, subclass);
    if (ability === null) return 0;
    return abilityModifier(effectiveAbilityScore(character, ability));
  }

  /** Add fixed grants and keep only the choices the new classes and background
   *  still allow. */
  private withSyncedProficiencies(character: Character): Character {
    const background = this.content().backgrounds.find(
      (entry) => entry.ref === character.background,
    );
    const classChoices = character.classes
      .map((entry) => this.classChoiceFor(entry.class))
      .filter((choice): choice is ClassChoice => choice !== undefined);
    const subclasses = character.classes
      .map((entry) => this.subclassChoiceFor(entry))
      .filter((choice): choice is SubclassChoice => choice !== undefined);
    const plan = buildProficiencyPlanFor(background, classChoices, subclasses);
    const synced = syncProficiencies(plan, character.skills, character.tools);
    return { ...character, ...synced };
  }

  subclassChoiceFor(entry: CharacterClass): SubclassChoice | undefined {
    if (entry.subclass === null) return undefined;
    return this.classChoiceFor(entry.class)?.subclasses.find(
      (choice) => choice.ref === entry.subclass,
    );
  }

  async save(): Promise<void> {
    const character = this.character();
    const problems = this.missing();
    if (problems.length > 0) {
      this.problems.set(problems.map((problem) => `still needed: ${problem}`));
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
      this.notice.set(
        this.uuid() === undefined || this.uuid() === ''
          ? 'Saved the character.'
          : 'Saved your changes.',
      );
    } catch (error) {
      this.problems.set([errorMessage(error)]);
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
      this.problems.set([errorMessage(error)]);
    }
  }

  private async loadCharacter(uuid: string): Promise<void> {
    try {
      const saved = await this.characters.load(uuid);
      if (saved === null) {
        this.problems.set([`no character with uuid "${uuid}" is stored`]);
        return;
      }
      this.character.set(saved);
      this.creationRules.set(rulesOf(saved));
      void this.loadSpeciesDetail(saved.species);
      for (const entry of saved.classes) {
        void this.loadClassOptions(entry.class);
      }
    } catch (error) {
      this.problems.set([errorMessage(error)]);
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
      this.classOptions.update((all) => ({ ...all, [ref]: emptyClassOptions() }));
      this.problems.set([errorMessage(error)]);
    }
  }

  /** The traits are read after the choice, not with the page. A slow answer for
   *  an earlier choice must not replace the current one. */
  private async loadSpeciesDetail(ref: string): Promise<void> {
    const request = this.speciesRequest + 1;
    this.speciesRequest = request;
    if (ref === '') {
      this.speciesDetail.set(null);
      return;
    }
    try {
      const detail = await this.characters.getSpeciesDetail(ref);
      if (request !== this.speciesRequest) return;
      this.speciesDetail.set(detail);
    } catch (error) {
      if (request !== this.speciesRequest) return;
      this.speciesDetail.set(null);
      this.problems.set([errorMessage(error)]);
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

const MODE_LABELS: Record<CreationMode, string> = {
  'step-by-step': 'Step by step',
  'quick-build': 'Quick build',
  premade: 'Premade',
};

function emptyContent(): CreationContent {
  return {
    skills: [],
    tools: [],
    items: [],
    conditions: [],
    languages: [],
    backgrounds: [],
    originFeats: [],
  };
}

function emptyClassOptions(): ClassOptions {
  return { feats: [], spells: [], weapons: [], invocations: [] };
}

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
  };
}

function missingRequirements(
  character: Character,
  method: AbilityMethod,
  totalLevel: number,
): string[] {
  const problems: string[] = [];
  if (character.name.trim() === '') problems.push('a name');
  if (character.species.trim() === '') problems.push('a species');
  if (character.background.trim() === '') problems.push('a background');
  if (character.classes.length === 0) problems.push('a class');
  if (totalLevel > 20) problems.push('a total level of 20 or less');
  if (!legalBackgroundAsi(character.backgroundAsi)) {
    problems.push('a legal background bonus (+2/+1 or +1/+1/+1)');
  }
  problems.push(...abilityScoreProblems(character, method));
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

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return 'the character could not be saved';
}

function mergeSkills(
  current: CharacterSkill[],
  added: readonly string[],
): CharacterSkill[] {
  const rows = [...current];
  for (const skill of added) {
    if (rows.some((entry) => entry.skill === skill)) continue;
    rows.push({ skill, proficient: true, expertise: false });
  }
  return rows;
}

function mergeTools(current: CharacterTool[], added: readonly string[]): CharacterTool[] {
  const rows = [...current];
  for (const tool of added) {
    if (rows.some((entry) => entry.tool === tool)) continue;
    rows.push({ tool, proficient: true });
  }
  return rows;
}

function mergeLanguages(
  current: CharacterLanguage[],
  added: readonly string[],
): CharacterLanguage[] {
  const rows = [...current];
  for (const language of added) {
    if (rows.some((entry) => entry.language === language)) continue;
    rows.push({ language });
  }
  return rows;
}

function mergeOriginFeats(
  current: CharacterOriginFeat[],
  added: readonly string[],
): CharacterOriginFeat[] {
  const rows = [...current];
  for (const feat of added) {
    if (rows.some((entry) => entry.feat === feat)) continue;
    rows.push({ feat, origin: 'species' });
  }
  return rows;
}
