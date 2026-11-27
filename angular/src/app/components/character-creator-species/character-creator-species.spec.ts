import { TestBed } from '@angular/core/testing';

import type { SpeciesChoice } from '@/models/Character';

import { CharacterCreatorSpecies } from './character-creator-species';

describe('CharacterCreatorSpecies', () => {
  const choices: SpeciesChoice[] = [
    {
      ref: 'my-homebrew/elf',
      name: 'Elf',
      variants: [{ ref: 'my-homebrew/high-elf', name: 'High Elf' }],
    },
  ];

  const create = async () => {
    await TestBed.configureTestingModule({
      imports: [CharacterCreatorSpecies],
    }).compileComponents();

    const fixture = TestBed.createComponent(CharacterCreatorSpecies);
    fixture.componentRef.setInput('choices', choices);
    await fixture.whenStable();
    return fixture;
  };

  it('reports the chosen species and clears the variant', async () => {
    const fixture = await create();
    let emitted: unknown;
    fixture.componentInstance.selectionChanged.subscribe((value) => (emitted = value));

    fixture.componentInstance.choseSpecies('my-homebrew/elf');

    expect(emitted).toEqual({ species: 'my-homebrew/elf', variant: null });
  });

  it('lists only the variants of the chosen species', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('species', 'my-homebrew/elf');
    await fixture.whenStable();

    expect(fixture.componentInstance.variants()).toEqual(choices[0].variants);
  });
});
