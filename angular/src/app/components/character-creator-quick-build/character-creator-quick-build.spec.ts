import { TestBed } from '@angular/core/testing';

import type { ClassChoice, SpeciesChoice } from '@/models/Character';

import {
  CharacterCreatorQuickBuild,
} from './character-creator-quick-build';
import type { QuickBuildChoice } from '@/characters/quickBuild';

describe('CharacterCreatorQuickBuild', () => {
  const classes: ClassChoice[] = [
    {
      ref: 'my-homebrew/fighter',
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
    },
  ];
  const species: SpeciesChoice[] = [
    { ref: 'my-homebrew/elf', name: 'Elf', variants: [] },
  ];

  const create = async () => {
    await TestBed.configureTestingModule({
      imports: [CharacterCreatorQuickBuild],
    }).compileComponents();

    const fixture = TestBed.createComponent(CharacterCreatorQuickBuild);
    fixture.componentRef.setInput('classes', classes);
    fixture.componentRef.setInput('species', species);
    fixture.componentRef.setInput('name', 'Thia');
    await fixture.whenStable();
    return fixture;
  };

  it('needs a name, a class and a species before building', async () => {
    const fixture = await create();
    expect(fixture.componentInstance.canBuild()).toBe(false);

    fixture.componentInstance.chooseClass('my-homebrew/fighter');
    expect(fixture.componentInstance.canBuild()).toBe(false);

    fixture.componentInstance.chooseSpecies('my-homebrew/elf');
    expect(fixture.componentInstance.canBuild()).toBe(true);

    fixture.componentRef.setInput('name', '  ');
    await fixture.whenStable();
    expect(fixture.componentInstance.canBuild()).toBe(false);
  });

  it('reports the chosen class and species for Quick Build', async () => {
    const fixture = await create();
    let emitted: QuickBuildChoice | undefined;
    fixture.componentInstance.buildRequested.subscribe((value) => (emitted = value));

    fixture.componentInstance.chooseClass('my-homebrew/fighter');
    fixture.componentInstance.chooseSpecies('my-homebrew/elf');
    fixture.componentInstance.build();

    expect(emitted).toEqual({
      classRef: 'my-homebrew/fighter',
      speciesRef: 'my-homebrew/elf',
    });
  });

  it('randomizes the same class and species the player chose', async () => {
    const fixture = await create();
    let emitted: QuickBuildChoice | undefined;
    fixture.componentInstance.randomizeRequested.subscribe(
      (value) => (emitted = value),
    );

    fixture.componentInstance.chooseClass('my-homebrew/fighter');
    fixture.componentInstance.chooseSpecies('my-homebrew/elf');
    fixture.componentInstance.randomize();

    expect(emitted).toEqual({
      classRef: 'my-homebrew/fighter',
      speciesRef: 'my-homebrew/elf',
    });
  });

  it('narrows the cards to the names searched for', async () => {
    const fixture = await create();
    const root = fixture.nativeElement as HTMLElement;
    const field = root.querySelector<HTMLInputElement>('app-list-search input')!;

    field.value = 'zz';
    field.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    expect(root.querySelectorAll('.pick-card')).toHaveLength(1);
  });

  it('shows the substitutions the generator made', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('notes', ['Chose the background "Wayfarer".']);
    await fixture.whenStable();

    expect(fixture.nativeElement.textContent).toContain('Wayfarer');
  });
});
