import { TestBed } from '@angular/core/testing';

import type { PremadeChoice } from '@/models/Character';

import { CharacterCreatorPremade } from './character-creator-premade';

describe('CharacterCreatorPremade', () => {
  const premades: PremadeChoice[] = [
    {
      ref: 'my-homebrew/roadwarden',
      name: 'Roadwarden',
      description: 'A fighter who keeps the road safe.',
      class: 'my-homebrew/fighter',
      className: 'Fighter',
      species: 'my-homebrew/elf',
      speciesName: 'Elf',
      variant: null,
      variantName: null,
      background: 'my-homebrew/wayfarer',
      backgroundName: 'Wayfarer',
    },
  ];

  const create = async (entries = premades) => {
    await TestBed.configureTestingModule({
      imports: [CharacterCreatorPremade],
    }).compileComponents();

    const fixture = TestBed.createComponent(CharacterCreatorPremade);
    fixture.componentRef.setInput('premades', entries);
    await fixture.whenStable();
    return fixture;
  };

  it('offers one card per premade and reports the one pressed', async () => {
    const second = { ...premades[0], ref: 'my-homebrew/scout', name: 'Scout' };
    const fixture = await create([...premades, second]);
    let emitted: PremadeChoice | undefined;
    fixture.componentInstance.premadeRequested.subscribe((value) => (emitted = value));

    const cards = (fixture.nativeElement as HTMLElement).querySelectorAll('.choice-card');
    expect(cards.length).toBe(2);
    cards[1].querySelector('button')!.click();

    expect(emitted).toEqual(second);
  });

  it('explains when no premade is installed', async () => {
    const fixture = await create([]);

    expect(fixture.nativeElement.textContent).toContain('No installed content pack');
  });

  it('shows the substitutions the generator made', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('notes', ['Chose the background "Wayfarer".']);
    await fixture.whenStable();

    expect(fixture.nativeElement.textContent).toContain('Wayfarer');
  });
});
