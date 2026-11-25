import { TestBed } from '@angular/core/testing';

import type { OriginChoices } from '@/models/Character';

import { CharacterCreatorOrigin } from './character-creator-origin';

describe('CharacterCreatorOrigin', () => {
  const choices: OriginChoices = {
    species: [
      {
        ref: 'my-homebrew/elf',
        name: 'Elf',
        variants: [{ ref: 'my-homebrew/high-elf', name: 'High Elf' }],
      },
    ],
    backgrounds: [{ ref: 'my-homebrew/wayfarer', name: 'Wayfarer' }],
  };

  const create = async () => {
    await TestBed.configureTestingModule({
      imports: [CharacterCreatorOrigin],
    }).compileComponents();

    const fixture = TestBed.createComponent(CharacterCreatorOrigin);
    fixture.componentRef.setInput('choices', choices);
    await fixture.whenStable();
    return fixture;
  };

  it('reports the chosen species and clears the variant', async () => {
    const fixture = await create();
    let emitted: unknown;
    fixture.componentInstance.selectionChanged.subscribe((value) => (emitted = value));

    fixture.componentInstance.choseSpecies('my-homebrew/elf');

    expect(emitted).toEqual({
      species: 'my-homebrew/elf',
      variant: null,
      background: '',
    });
  });

  it('lists only the variants of the chosen species', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('species', 'my-homebrew/elf');
    await fixture.whenStable();

    expect(fixture.componentInstance.variants()).toEqual(choices.species[0].variants);
  });
});
