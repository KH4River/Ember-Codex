import { Component, computed, signal } from '@angular/core';
import { MatTabsModule } from '@angular/material/tabs';

import { CharacterCreatorRules } from '@/components/character-creator-rules/character-creator-rules';
import { CharacterCreatorSummary } from '@/components/character-creator-summary/character-creator-summary';
import { CharacterCreatorClassSelector } from '@/components/character-creator-class-selector/character-creator-class-selector';
import { CharacterCreatorAbilities } from '@/components/character-creator-abilities/character-creator-abilities';
import type { Character, CharacterBaseData, CharacterCreationRules } from '@/models/Character';
import { MatAnchor } from "@angular/material/button";

@Component({
  selector: 'app-character-creation-page',
  imports: [
    MatTabsModule,
    CharacterCreatorRules,
    CharacterCreatorSummary,
    CharacterCreatorClassSelector,
    CharacterCreatorAbilities,
    MatAnchor
],
  templateUrl: './character-creation-page.html',
  styleUrl: './character-creation-page.scss',
})
export class CharacterCreationPage {
  readonly character = signal<Character>(initialCharacter());
  readonly creationRules = signal<CharacterCreationRules>({
    levelingType: 'xp',
    hpType: 'fixed',
    ignoreCoinWeight: true,
    obeyMulticlassRequirements: false,
  });

  readonly baseData = computed<CharacterBaseData>(() => {
    const character = this.character();
    return {
      name: character.name,
      imgSrc: character.image.src ?? '',
      imgAltText: character.image.altText ?? '',
    };
  });

  updateBaseData(baseData: CharacterBaseData) {
    this.character.update((character) => ({
      ...character,
      name: baseData.name,
      image: { src: baseData.imgSrc, altText: baseData.imgAltText },
    }));
  }

  updateRules(rules: CharacterCreationRules) {
    this.creationRules.set(rules);
  }
}

/** A new character: the placeholder image the creator has always shown, and
 *  empty lists for every step that has not run yet. */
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
    rules: {
      hpType: 'fixed',
      hpRollL1: null,
      ignoreCoinWeight: true,
      obeyMulticlassRequirements: false,
    },
    abilities: [],
    backgroundAsi: [],
    skills: [],
    tools: [],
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
