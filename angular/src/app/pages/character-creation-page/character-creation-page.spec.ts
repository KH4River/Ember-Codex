import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import type { ClassChoice } from '@/models/Character';

import { CharacterCreationPage } from './character-creation-page';

const fighter: ClassChoice = {
  ref: 'test/fighter',
  name: 'Fighter',
  hitDie: 10,
  savingThrows: ['STR', 'CON'],
  skills: [],
  tools: [],
  skillChoice: null,
  toolChoice: null,
  subclasses: [],
  grantSlots: [],
  cantripCounts: [],
  preparedCounts: [],
  spellSlots: [],
  slotRecovery: null,
  masteryCategories: [],
  armourTypes: [],
  multiclassPrereqs: [],
  spellcastingAbility: null,
  castingProgression: 'none',
  weaponCategories: [],
  features: [],
};

describe('CharacterCreationPage', () => {
  let component: CharacterCreationPage;
  let fixture: ComponentFixture<CharacterCreationPage>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CharacterCreationPage],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(CharacterCreationPage);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('asks how to build before showing the creation steps', () => {
    expect(component.choosingMode()).toBe(true);
    expect(component.showSteps()).toBe(false);
  });

  it('opens the steps when step by step is chosen', () => {
    component.chooseMode('step-by-step');

    expect(component.choosingMode()).toBe(false);
    expect(component.showSteps()).toBe(true);
  });

  it('keeps the steps closed until quick build produces a character', () => {
    component.chooseMode('quick-build');

    expect(component.showSteps()).toBe(false);
  });

  it('skips the choice when editing a stored character', async () => {
    fixture.componentRef.setInput('uuid', 'stored-character');
    await fixture.whenStable();

    expect(component.choosingMode()).toBe(false);
    expect(component.showSteps()).toBe(true);
  });

  it('leaves out the spell section for a class that casts none', () => {
    setClass(component, fighter);

    expect(component.showsSpells(entryFor(fighter))).toBe(false);
  });

  it('shows the spell section once the class has spells', () => {
    const wizard: ClassChoice = {
      ...fighter,
      ref: 'test/wizard',
      name: 'Wizard',
      cantripCounts: [{ level: 1, count: 3 }],
      preparedCounts: [{ level: 1, spellLevel: 1, maxPrepared: 4 }],
      spellSlots: [{ level: 1, slotLevel: 1, count: 2 }],
      spellcastingAbility: 'INT',
      castingProgression: 'full',
      weaponCategories: [],
      features: [],
    };
    setClass(component, wizard);

    expect(component.showsSpells(entryFor(wizard))).toBe(true);
  });

  it('keeps the spell section when a subclass grants a spell', () => {
    const spellblade: ClassChoice = {
      ...fighter,
      subclasses: [
        {
          ref: 'test/spellblade',
          name: 'Spellblade',
          unlockLevel: 1,
          skills: [],
          tools: [],
          grantedSpells: [
            { spell: 'test/shield', name: 'Shield', grantLevel: 1, replaceable: false },
          ],
          spellcastingAbility: 'INT',
          cantripCounts: [],
          preparedCounts: [],
          spellSlots: [],
          spells: [],
        },
      ],
    };
    setClass(component, spellblade);
    component.character.update((character) => ({
      ...character,
      classes: [entryFor(spellblade, 'test/spellblade')],
    }));

    expect(component.showsSpells(entryFor(spellblade, 'test/spellblade'))).toBe(true);
  });

  it('shows the spell section when the chosen subclass casts', () => {
    const eldritchKnight: ClassChoice = {
      ...fighter,
      subclasses: [
        {
          ref: 'test/eldritch-knight',
          name: 'Eldritch Knight',
          unlockLevel: 3,
          skills: [],
          tools: [],
          grantedSpells: [],
          spellcastingAbility: 'INT',
          cantripCounts: [{ level: 3, count: 2 }],
          preparedCounts: [{ level: 3, spellLevel: 1, maxPrepared: 3 }],
          spellSlots: [{ level: 3, slotLevel: 1, count: 2 }],
          spells: [],
        },
      ],
    };
    setClass(component, eldritchKnight);
    component.character.update((character) => ({
      ...character,
      classes: [{ class: eldritchKnight.ref, level: 3, subclass: 'test/eldritch-knight' }],
    }));

    const entry = { class: eldritchKnight.ref, level: 3, subclass: 'test/eldritch-knight' };
    expect(component.showsSpells(entry)).toBe(true);
  });
});

function entryFor(choice: ClassChoice, subclass: string | null = null) {
  return { class: choice.ref, level: 1, subclass };
}

function setClass(
  component: CharacterCreationPage,
  choice: ClassChoice,
): void {
  component.classes.set([choice]);
  component.character.update((character) => ({
    ...character,
    classes: [entryFor(choice)],
  }));
}
