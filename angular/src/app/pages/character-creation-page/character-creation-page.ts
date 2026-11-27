import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { MatTabsModule } from '@angular/material/tabs';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';

import { CharacterCreatorAbilities } from '@/components/character-creator-abilities/character-creator-abilities';
import { CharacterCreatorBackground } from '@/components/character-creator-background/character-creator-background';
import { CharacterCreatorClassSelector } from '@/components/character-creator-class-selector/character-creator-class-selector';
import { CharacterCreatorDetails } from '@/components/character-creator-details/character-creator-details';
import { CharacterCreatorEquipment } from '@/components/character-creator-equipment/character-creator-equipment';
import { CharacterCreatorGrants } from '@/components/character-creator-grants/character-creator-grants';
import { CharacterCreatorRules } from '@/components/character-creator-rules/character-creator-rules';
import { CharacterCreatorSpecies, type SpeciesSelection } from '@/components/character-creator-species/character-creator-species';
import { CharacterCreatorSpells, type SpellSelection } from '@/components/character-creator-spells/character-creator-spells';
import { CharacterCreatorSummary } from '@/components/character-creator-summary/character-creator-summary';
import { CharactersService } from '@/characters/characters.service';
import { abilityScoreProblems } from '@/characters/abilityScores';
import { abilityModifier, applyClassSavingThrows, derivedHpMax, effectiveAbilityScore } from '@/characters/derive';
import {
  buildGrantPlan,
  grantPlanProblems,
  syncGrants,
  type GrantSelection,
} from '@/characters/grants';
import { originFeatPool } from '@/characters/originFeats';
import { buildProficiencyPlan, proficiencyProblems, syncProficiencies } from '@/characters/proficiencies';
import {
  buildSpellPlan,
  spellContentProblems,
  spellPlanProblems,
  syncSpells,
} from '@/characters/spells';
import {
  ABILITY_CODES,
  type AbilityMethod,
  type Character,
  type CharacterAbility,
  type CharacterBackgroundAsi,
  type CharacterBaseData,
  type CharacterCondition,
  type CharacterCreationRules,
  type CharacterIdentity,
  type CharacterItem,
  type CharacterLanguage,
  type CharacterOriginFeat,
  type CharacterSkill,
  type CharacterTool,
  type ClassChoice,
  type ClassOptions,
  type CreationContent,
  type OriginChoices,
  type SpeciesDetail,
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
    CharacterCreatorBackground,
    CharacterCreatorSpecies,
    CharacterCreatorAbilities,
    CharacterCreatorEquipment,
    CharacterCreatorDetails,
    CharacterCreatorSpells,
    MatButtonModule,
    RouterLink,
  ],
  templateUrl: './character-creation-page.html',
  styleUrl: './character-creation-page.scss',
})
export class CharacterCreationPage implements OnInit {
  private readonly characters = inject(CharactersService);
  private speciesRequest = 0;
  private classOptionsRequest = 0;

  /** The edit route passes the uuid it loaded. A new character has none. */
  readonly uuid = input<string>();

  readonly character = signal<Character>(initialCharacter());
  readonly creationRules = signal<CharacterCreationRules>(initialRules());
  readonly origins = signal<OriginChoices>({ species: [], backgrounds: [] });
  readonly content = signal<CreationContent>(emptyContent());
  readonly classes = signal<ClassChoice[]>([]);
  readonly classOptions = signal<ClassOptions>(emptyClassOptions());
  readonly speciesDetail = signal<SpeciesDetail | null>(null);
  readonly selectedClass = signal<string | null>(null);
  readonly selectedSubclass = signal<string | null>(null);
  readonly classLevel = signal(1);
  readonly problems = signal<string[]>([]);
  readonly notice = signal<string | null>(null);
  readonly busy = signal(false);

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
    const klass = this.selectedClassChoice();
    const parts: string[] = [];
    if (species !== undefined) parts.push(species.name);
    if (background !== undefined) parts.push(background.name);
    if (klass !== undefined) parts.push(`${klass.name} ${this.classLevel()}`);
    return parts.join(' · ');
  });

  /** 2024: 1st level is the class die plus the CON modifier. */
  readonly derivedHp = computed(() => {
    const chosen = this.classes().find((entry) => entry.ref === this.selectedClass());
    if (chosen === undefined) return null;
    return derivedHpMax(this.character(), chosen.hitDie, this.classLevel());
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

  readonly selectedClassChoice = computed(() =>
    this.classes().find((entry) => entry.ref === this.selectedClass()),
  );

  readonly selectedSubclassChoice = computed(() =>
    this.selectedClassChoice()?.subclasses.find(
      (entry) => entry.ref === this.selectedSubclass(),
    ),
  );

  readonly proficiencyPlan = computed(() =>
    buildProficiencyPlan(
      this.backgroundDetail(),
      this.selectedClassChoice(),
      this.selectedSubclassChoice(),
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
    ),
  );

  readonly castingModifier = computed(() => {
    const choice = this.selectedClassChoice();
    if (choice === undefined) return 0;
    return this.castingModifierFor(this.character(), choice);
  });

  readonly spellPlan = computed(() => {
    const choice = this.selectedClassChoice();
    if (choice === undefined) return null;
    return buildSpellPlan(choice, this.classLevel(), this.castingModifier());
  });

  readonly spellProblems = computed(() => {
    const choice = this.selectedClassChoice();
    const plan = this.spellPlan();
    if (choice === undefined || plan === null) return [];
    const character = this.character();
    return [
      ...spellPlanProblems(plan, character.spells, character.cantrips, choice.ref),
      ...spellContentProblems(
        plan,
        character.spells,
        character.cantrips,
        choice.ref,
        this.classOptions(),
      ),
    ];
  });

  /** The creation page cannot offer a choice until a pack supplies the rows. */
  readonly hasContent = computed(
    () =>
      this.origins().species.length > 0 &&
      this.origins().backgrounds.length > 0 &&
      this.classes().length > 0,
  );

  readonly missing = computed(() => [
    ...missingRequirements(this.character(), this.creationRules().abilityMethod),
    ...subclassRequirement(
      this.classLevel(),
      this.selectedClassChoice(),
      this.selectedSubclass(),
    ),
    ...proficiencyProblems(this.proficiencyPlan(), this.character()),
    ...this.grantProblems(),
    ...this.spellProblems(),
  ]);

  /** The save button is a promise the page can keep: it appears only when the
   *  character has every row the schema requires. */
  readonly canSave = computed(() => this.missing().length === 0);

  constructor() {
    void this.loadChoices();
  }

  ngOnInit(): void {
    const uuid = this.uuid();
    if (uuid !== undefined && uuid !== '') {
      void this.loadCharacter(uuid);
    }
  }

  updateBaseData(baseData: CharacterBaseData): void {
    this.character.update((character) => ({
      ...character,
      name: baseData.name,
      image: { src: baseData.imgSrc, altText: baseData.imgAltText },
    }));
  }

  updateRules(rules: CharacterCreationRules): void {
    this.creationRules.set(rules);
  }

  updateAbilities(abilities: CharacterAbility[]): void {
    const chosen = this.classes().find((entry) => entry.ref === this.selectedClass());
    const derived =
      chosen === undefined ? abilities : applyClassSavingThrows(abilities, chosen.savingThrows);
    this.character.update((character) =>
      this.recalculateForCreation({ ...character, abilities: derived }),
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
      return this.recalculateForCreation(
        this.withSyncedProficiencies(next, this.selectedClass(), this.selectedSubclass()),
      );
    });
  }

  updateClass(choice: ClassChoice | null): void {
    const changed = choice?.ref !== this.selectedClass();
    this.selectedClass.set(choice?.ref ?? null);
    this.selectedSubclass.set(null);
    void this.loadClassOptions(choice?.ref ?? null);
    this.character.update((character) => {
      const abilities =
        choice === null
          ? character.abilities
          : applyClassSavingThrows(character.abilities, choice.savingThrows);
      const next = {
        ...character,
        abilities,
        // A new class brings its own spell list; keeping the old rows would
        // name spells the new class cannot cast.
        spells: changed ? [] : character.spells,
        cantrips: changed ? [] : character.cantrips,
        classes: choice === null ? [] : [{ class: choice.ref, level: this.classLevel(), subclass: null }],
      };
      return this.withSyncedProficiencies(
        this.withSyncedGrants(this.withDerivedHp(next)),
        choice?.ref ?? null,
        null,
      );
    });
  }

  updateSubclass(subclass: string | null): void {
    const chosen = this.selectedClassChoice()?.subclasses.find(
      (entry) => entry.ref === subclass,
    );
    if (chosen !== undefined && chosen.unlockLevel > this.classLevel()) return;
    this.selectedSubclass.set(subclass);
    this.character.update((character) => {
      const classes = character.classes;
      if (classes.length === 0) return character;
      const next = {
        ...character,
        classes: [{ ...classes[0], subclass }],
      };
      return this.withSyncedProficiencies(next, this.selectedClass(), subclass);
    });
  }

  updateClassLevel(value: number | string): void {
    const level = Number(value);
    if (!Number.isInteger(level) || level < 1 || level > 20) return;
    this.classLevel.set(level);
    const current = this.selectedSubclassChoice();
    const subclass = current !== undefined && current.unlockLevel <= level ? current.ref : null;
    this.selectedSubclass.set(subclass);
    this.character.update((character) => {
      if (character.classes.length === 0) return character;
      const next = {
        ...character,
        classes: [{ ...character.classes[0], level, subclass }],
      };
      return this.withSyncedProficiencies(
        this.withSyncedGrants(this.withSyncedSpells(this.withDerivedHp(next))),
        character.classes[0].class,
        subclass,
      );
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

  /** Hit points belong to the class, so only a new character follows a change
   *  to CON. Recomputing a stored character would silently heal it. */
  private recalculateForCreation(character: Character): Character {
    const uuid = this.uuid();
    if (uuid !== undefined && uuid !== '') return character;
    return this.withDerivedHp(character);
  }

  private withDerivedHp(character: Character): Character {
    const chosen = this.classes().find((entry) => entry.ref === this.selectedClass());
    if (chosen === undefined) return character;
    const max = derivedHpMax(character, chosen.hitDie, this.classLevel());
    return { ...character, hp: { max, current: max, temp: character.hp.temp } };
  }

  /** Keep only the picks the new class and level still open. Legal choices
   *  survive, and an ability bonus goes with the pick that held it. */
  private withSyncedGrants(character: Character): Character {
    const plan = buildGrantPlan(character.classes, this.classes());
    const synced = syncGrants(plan, character.grantPicks, character.asiBonuses);
    return { ...character, ...synced };
  }

  /** Keep only the spells the new level still allows. If the class's spell list
   *  has not arrived yet, the rows are left for validation rather than wiped. */
  private withSyncedSpells(character: Character): Character {
    const choice = this.selectedClassChoice();
    if (choice === undefined) return character;
    if (this.classOptions().spells.length === 0) return character;
    const level = character.classes[0]?.level ?? this.classLevel();
    const plan = buildSpellPlan(
      choice,
      level,
      this.castingModifierFor(character, choice),
    );
    const synced = syncSpells(
      plan,
      this.classOptions(),
      character.spells,
      character.cantrips,
      choice.ref,
    );
    return { ...character, ...synced };
  }

  private castingModifierFor(character: Character, choice: ClassChoice): number {
    if (choice.spellcastingAbility === null) return 0;
    return abilityModifier(effectiveAbilityScore(character, choice.spellcastingAbility));
  }

  /** Add fixed grants and keep only the choices the new class/background
   *  still allows. */
  private withSyncedProficiencies(
    character: Character,
    classRef: string | null,
    subclassRef: string | null,
  ): Character {
    const background = this.content().backgrounds.find(
      (entry) => entry.ref === character.background,
    );
    const classChoice = this.classes().find((entry) => entry.ref === classRef);
    const subclass = classChoice?.subclasses.find((entry) => entry.ref === subclassRef);
    const plan = buildProficiencyPlan(background, classChoice, subclass);
    const synced = syncProficiencies(plan, character.skills, character.tools);
    return { ...character, ...synced };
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
      const [origins, classes, content] = await Promise.all([
        this.characters.listOrigins(),
        this.characters.listClasses(),
        this.characters.listCreationContent(),
      ]);
      this.origins.set(origins);
      this.classes.set(classes);
      this.content.set(content);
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
      this.classLevel.set(saved.classes[0]?.level ?? 1);
      this.selectedClass.set(saved.classes[0]?.class ?? null);
      this.selectedSubclass.set(saved.classes[0]?.subclass ?? null);
      void this.loadSpeciesDetail(saved.species);
      void this.loadClassOptions(saved.classes[0]?.class ?? null);
    } catch (error) {
      this.problems.set([errorMessage(error)]);
    }
  }

  /** The class's feat and weapon pools arrive after the class is chosen. A
   *  slow answer for an earlier class must not replace the current one. */
  private async loadClassOptions(ref: string | null): Promise<void> {
    const request = this.classOptionsRequest + 1;
    this.classOptionsRequest = request;
    if (ref === null || ref === '') {
      this.classOptions.set(emptyClassOptions());
      return;
    }
    try {
      const options = await this.characters.listClassOptions(ref);
      if (request !== this.classOptionsRequest) return;
      this.classOptions.set(options);
    } catch (error) {
      if (request !== this.classOptionsRequest) return;
      this.classOptions.set(emptyClassOptions());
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
  };
}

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
  return { feats: [], spells: [], weapons: [] };
}

/** A new character: the placeholder image the creator has always shown, six
 *  ability rows and empty lists for every step that has not run yet. */
function initialCharacter(): Character {
  return {
    uuid: crypto.randomUUID(),
    name: '',
    image: { src: 'https://placehold.co/100x100', altText: 'Placeholder image' },
    species: '',
    variant: null,
    background: '',
    experiencePoints: 0,
    hp: { max: 1, current: 1, temp: 0 },
    inspiration: false,
    rests: { short: 0, long: 0 },
    identity: {
      alignment: null,
      appearance: null,
      backstory: null,
      personalityTraits: null,
      ideals: null,
      bonds: null,
      flaws: null,
    },
    rules: {
      hpType: 'fixed',
      hpRollL1: null,
      ignoreCoinWeight: true,
      obeyMulticlassRequirements: false,
      abilityMethod: 'manual',
    },
    abilities: ABILITY_CODES.map((ability) => ({ ability, base: 10, proficient: false })),
    backgroundAsi: [],
    skills: [],
    tools: [],
    languages: [],
    classes: [],
    grantPicks: [],
    asiBonuses: [],
    originFeats: [],
    epicBoons: [],
    grantedSpells: [],
    spells: [],
    cantrips: [],
    items: [],
    conditions: [],
    effects: [],
    damageModifiers: [],
    spellSlotSpends: [],
  };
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
  };
}

function missingRequirements(character: Character, method: AbilityMethod): string[] {
  const problems: string[] = [];
  if (character.name.trim() === '') problems.push('a name');
  if (character.species.trim() === '') problems.push('a species');
  if (character.background.trim() === '') problems.push('a background');
  if (character.classes.length === 0) problems.push('a class');
  if (character.backgroundAsi.length !== 3) {
    problems.push('three background ability bonuses');
  }
  problems.push(...abilityScoreProblems(character, method));
  return problems;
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
