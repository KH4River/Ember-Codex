import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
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
import { CharacterCreatorQuickBuild } from '@/components/character-creator-quick-build/character-creator-quick-build';
import { CharacterCreatorRules } from '@/components/character-creator-rules/character-creator-rules';
import { CharacterCreatorSpecies } from '@/components/character-creator-species/character-creator-species';
import { CharacterCreatorSpells } from '@/components/character-creator-spells/character-creator-spells';
import { CharacterCreatorStart } from '@/components/character-creator-start/character-creator-start';
import { CharacterCreatorSummary } from '@/components/character-creator-summary/character-creator-summary';
import { CharactersService } from '@/characters/characters.service';
import { LocaleService } from '../../locale/locale.service';
import { CharacterDraftService } from '@/characters/character-draft.service';
import * as changes from '@/characters/creationChanges';
import type { CreationEdit, EquipmentState } from '@/characters/creationChanges';
import { missingRequirements, softFindings } from '@/characters/creationRequirements';
import * as reads from '@/characters/creationSources';
import {
  derivedHp,
  draftName,
  footerStatus,
  hasContent,
  identityLine,
  modeLabel,
  saveLabel,
  type CreationMode,
} from '@/characters/creationSummary';
import { proficiencyBonusFor } from '@/characters/derive';
import { backgroundPackages, classPackages } from '@/characters/equipment';
import { featureChoiceProjections, type FeatureScope } from '@/characters/featureChoices';
import type { GrantSelection } from '@/characters/grants';
import type { SpeciesSelection } from '@/characters/creationSpecies';
import { classPrereqText } from '@/characters/multiclass';
import { originFeatPool } from '@/characters/originFeats';
import type { QuickBuildChoice } from '@/characters/quickBuild';
import { createCreationStore } from '@/characters/creationStore';
import { buildSpellPlan, spellbookPicks, type SpellSelection } from '@/characters/spells';
import {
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
  type FeatureDetail,
  type GrantedSpellChoice,
  type PremadeChoice,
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
export class CharacterCreationPage {
  private readonly characters = inject(CharactersService);
  private readonly drafts = inject(CharacterDraftService);
  private readonly router = inject(Router);
  protected readonly locale = inject(LocaleService);

  /** The edit route passes the uuid it loaded. A new character has none. */
  readonly uuid = input<string>();

  /** One store per character; it holds everything the steps draw. */
  readonly store = computed(() =>
    createCreationStore(this.characters, this.drafts, this.uuid() ?? null, (message) =>
      this.locale.t(message),
    ),
  );
  private readonly changes = signal(0);
  private readonly state = computed(() => {
    this.changes();
    return this.store().state();
  });

  readonly character = computed(() => this.state().character);
  readonly creationRules = computed(() => this.state().rules);
  readonly origins = computed(() => this.state().origins);
  readonly content = computed(() => this.state().content);
  /** The pack rows arrive asynchronously; until they do the page shows a
   *  loading state, not "no content is installed". */
  readonly contentLoading = computed(() => this.state().contentLoading);
  readonly classes = computed(() => [...this.state().classes]);
  readonly premades = computed(() => [...this.state().premades]);
  readonly speciesDetail = computed(() => this.state().speciesDetail);
  readonly problems = computed(() => this.state().problems);
  readonly notice = computed(() => this.state().notice);
  readonly quickBuildNotes = computed(() => [...this.state().notes]);
  readonly busy = computed(() => this.state().busy);
  readonly mode = computed(() => this.state().mode);
  readonly draft = computed(() => this.state().offeredDraft);

  readonly baseData = computed<CharacterBaseData>(() => {
    const character = this.character();
    return {
      name: character.name,
      imgSrc: character.image.src ?? '',
      imgAltText: character.image.altText ?? '',
    };
  });

  readonly identity = computed(() => identityLine(this.state()));

  readonly totalLevel = computed(() => reads.totalLevel(this.character()));

  /** A feat choice can count its picks by this. */
  readonly proficiencyBonus = computed(() => proficiencyBonusFor(this.totalLevel()));

  readonly derivedHp = computed(() => derivedHp(this.state()));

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
    reads.proficiencyPlanFor(this.state(), this.character()),
  );

  /** Features whose choices the character must answer. */
  readonly featureScopes = computed<FeatureScope[]>(() =>
    reads.featureScopes(this.state(), this.character()),
  );

  /** Skills and tools a feature choice owns. The Details step shows them
   *  separately from the class pool instead of calling them unoffered. */
  readonly ownedProficiencies = computed(() =>
    featureChoiceProjections(
      this.character().featureChoices,
      this.featureScopes().map((scope) => scope.feature),
    ),
  );

  readonly canAddClass = computed(
    () =>
      this.character().classes.length < this.classes().length &&
      this.totalLevel() < 20,
  );

  readonly hasContent = computed(() => hasContent(this.state()));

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
    () => !this.isNew() || this.mode() === 'step-by-step' || this.state().hasGenerated,
  );

  readonly crumbLabel = computed(() =>
    this.locale.t({
      key: this.uuid() ? 'creation.crumb.edit' : 'creation.crumb.new',
    }),
  );

  draftName(character: Character): string {
    return draftName(character, (message) => this.locale.t(message));
  }

  readonly modeLabel = computed(() =>
    modeLabel(this.mode(), (message) => this.locale.t(message)),
  );

  readonly softFindings = computed(() =>
    softFindings(this.state(), (message) => this.locale.t(message)),
  );

  readonly missing = computed(() =>
    missingRequirements(this.state(), (message) => this.locale.t(message)),
  );

  readonly footer = computed(() =>
    footerStatus(this.state(), (message) => this.locale.t(message)),
  );

  readonly saveLabel = computed(() =>
    saveLabel(this.softFindings(), false, (message) => this.locale.t(message)),
  );

  readonly saveButtonLabel = computed(() =>
    saveLabel(this.softFindings(), this.busy(), (message) => this.locale.t(message)),
  );

  /** The save button is a promise the page can keep: it appears only when the
   *  character has every row the schema requires. */
  readonly canSave = computed(() => this.missing().length === 0);

  constructor() {
    effect((onCleanup) => {
      const store = this.store();
      const stop = store.subscribe(() => this.changes.update((count) => count + 1));
      untracked(() => void store.load());
      onCleanup(() => {
        stop();
        void store.flush();
      });
    });
  }

  classChoiceFor(ref: string): ClassChoice | undefined {
    return reads.classChoiceFor(this.state(), ref);
  }

  /** The class's features for the choice picker, child features included. */
  featuresForClass(entry: CharacterClass): FeatureDetail[] {
    return reads.featuresForClass(this.state(), this.character(), entry);
  }

  /** The class's own features for the text panel. An option the player chose is
   *  already named by the picker, so it is not printed twice. */
  classTextFor(entry: CharacterClass): FeatureDetail[] {
    return reads.classTextFor(this.state(), entry);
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
    return this.state().classOptions[ref] ?? reads.emptyClassOptions();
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

  spellOptionsFor(entry: CharacterClass): ClassOptions {
    return reads.spellOptionsFor(this.state(), entry);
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
    this.store().setRules(rules);
  }

  chooseMode(mode: CreationMode): void {
    this.store().chooseMode(mode);
  }

  changeMode(): void {
    this.store().changeMode();
  }

  resumeDraft(): void {
    this.store().resumeDraft();
  }

  discardDraft(): void {
    this.store().discardDraft();
  }

  quickBuild(choice: QuickBuildChoice): Promise<void> {
    return this.store().quickBuild(choice);
  }

  randomize(choice: QuickBuildChoice): Promise<void> {
    return this.store().randomize(choice);
  }

  usePremade(premade: PremadeChoice): Promise<void> {
    return this.store().usePremade(premade);
  }

  updateAbilities(abilities: CharacterAbility[]): void {
    this.edit(changes.setAbilities(abilities));
  }

  updateAbilityMethod(abilityMethod: AbilityMethod): void {
    this.updateRules({ ...this.creationRules(), abilityMethod });
  }

  updateSpecies(selection: SpeciesSelection): void {
    this.edit(changes.setSpecies(selection.species, selection.variant));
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
    this.updateRules({ ...this.creationRules(), allowCustomEquipment });
  }

  /** The player wrote an item in the equipment step. The content read is
   *  refreshed because the list is drawn from it, not from the character. */
  protected addCreatedItem(ref: Ref): void {
    this.edit(changes.addCreatedItem(ref));
    void this.store().refreshContent();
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
    return reads.featFeatures(this.state(), this.character());
  }

  subclassChoiceFor(entry: CharacterClass): SubclassChoice | undefined {
    return reads.subclassChoiceFor(this.state(), entry);
  }

  private edit(change: CreationEdit): void {
    this.store().edit(change);
  }

  /** Saved is not the end of the job: the sheet is where the character is read
   *  next, so every save lands there, a new one and an edit alike. */
  async save(): Promise<void> {
    const uuid = await this.store().save();
    if (uuid === null) return;
    await this.router.navigate(['/characters', uuid, 'sheet']);
  }
}
