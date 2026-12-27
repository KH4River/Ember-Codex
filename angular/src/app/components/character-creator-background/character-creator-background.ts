import { Component, computed, inject, input, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';

import {
  applyBonus,
  bonusView,
  chosenOriginFeat,
  chooseDistribution,
  givePlusTwo,
  originFeatRows,
  toggleBonus,
  type BonusMemory,
  type BonusResult,
  type BonusState,
  type Distribution,
} from '@/characters/creationBackground';
import { plainProse } from '@/characters/prose';
import type { MessageRef } from '@/i18n/messages';
import { LocaleService } from '@/locale/locale.service';
import {
  languageLabel as languageLabelFn,
  skillLabel as skillLabelFn,
  toolLabel as toolLabelFn,
} from '@/i18n/vocabulary';
import type {
  BackgroundChoice,
  CharacterAbility,
  CharacterBackgroundAsi,
  CharacterOriginFeat,
  ContentChoice,
  FeatureDetail,
} from '@/models/Character';
import type { AbilityCode } from '@/models/ContentPack';

type Translate = (message: MessageRef) => string;

/** The background, the three ability bonuses it grants, and its Origin feat.
 *  The pools come from the background the player chose; a stale pick from a
 *  previous background is the page's to clear. */
@Component({
  selector: 'app-character-creator-background',
  imports: [MatButtonModule, MatFormFieldModule, MatSelectModule],
  templateUrl: './character-creator-background.html',
  styleUrl: './character-creator-background.scss',
})
export class CharacterCreatorBackground {
  backgrounds = input.required<BackgroundChoice[]>();
  background = input<string>('');
  abilities = input.required<CharacterAbility[]>();
  backgroundAbilities = input.required<AbilityCode[]>();
  originFeatChoices = input.required<ContentChoice[]>();
  backgroundAsi = input.required<CharacterBackgroundAsi[]>();
  originFeats = input.required<CharacterOriginFeat[]>();
  grantedSkills = input<ContentChoice[]>([]);
  grantedTools = input<ContentChoice[]>([]);
  features = input<FeatureDetail[]>([]);
  languages = input<ContentChoice[]>([]);

  backgroundChanged = output<string>();
  backgroundAsiChanged = output<CharacterBackgroundAsi[]>();
  originFeatsChanged = output<CharacterOriginFeat[]>();

  private readonly memory = signal<BonusMemory>({ chosen: null, warning: null });
  protected readonly locale = inject(LocaleService);
  protected readonly plainProse = plainProse;
  private readonly t: Translate = (message) => this.locale.t(message);
  /** The three grants name rules vocabulary, so the catalogue speaks for the
   *  standard ones and a pack's own tool or language keeps its name. */
  skillLabel(choice: ContentChoice): string {
    return skillLabelFn(choice.ref, choice.name, this.t);
  }

  toolLabel(choice: ContentChoice): string {
    return toolLabelFn(choice.ref, choice.name, this.t);
  }

  languageLabel(choice: ContentChoice): string {
    return languageLabelFn(choice.ref, choice.name, this.t);
  }

  readonly warning = computed(() => this.memory().warning);

  private readonly bonusState = computed<BonusState>(() => ({
    abilities: this.abilities(),
    backgroundAbilities: this.backgroundAbilities(),
    asi: this.backgroundAsi(),
    chosen: this.memory().chosen,
  }));

  readonly bonuses = computed(() => bonusView(this.bonusState(), this.t));

  choseBackground(background: string): void {
    this.backgroundChanged.emit(background);
  }

  setDistribution(distribution: Distribution): void {
    this.apply(chooseDistribution(this.bonusState(), distribution, this.t));
  }

  toggleBackgroundAbility(code: AbilityCode, checked: boolean): void {
    this.apply(toggleBonus(this.bonusState(), code, checked, this.t));
  }

  setPlusTwo(code: AbilityCode): void {
    this.apply(givePlusTwo(this.bonusState(), code, this.t));
  }

  hasLegacyDistribution(): boolean {
    return this.bonuses().legacy;
  }

  repairAsPlusTwoOne(): void {
    this.setDistribution('2/1');
  }

  repairAsEven(): void {
    this.setDistribution('1/1/1');
  }

  originFeat(): string | null {
    return chosenOriginFeat(this.originFeats());
  }

  /** The chosen Origin feat, with the rules text the pack read alongside it. */
  selectedOriginFeat(): ContentChoice | null {
    const ref = this.originFeat();
    if (ref === null) return null;
    return this.originFeatChoices().find((feat) => feat.ref === ref) ?? null;
  }

  readonly originFeatInfoOpen = signal(false);

  toggleOriginFeatInfo(): void {
    this.originFeatInfoOpen.update((open) => !open);
  }

  choseOriginFeat(ref: string | null): void {
    this.originFeatInfoOpen.set(false);
    this.originFeatsChanged.emit(originFeatRows(ref));
  }

  private apply(result: BonusResult): void {
    const next = applyBonus(this.memory(), result);
    this.memory.set(next.memory);
    if (next.asi !== null) this.backgroundAsiChanged.emit(next.asi);
  }
}
