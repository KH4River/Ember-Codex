import { TestBed } from '@angular/core/testing';

import { LocaleService } from '@/locale/locale.service';
import type { SpeciesChoice, SpeciesDetail } from '@/models/Character';

import { CharacterCreatorSpecies } from './character-creator-species';

const detail: SpeciesDetail = {
  ref: 'my-homebrew/elf',
  name: 'Elf',
  size: 'medium',
  speed: 30,
  features: [
    {
      ref: 'my-homebrew/elf-darkvision',
      name: 'Darkvision',
      description: 'You can see in dim light within 60 feet as if it were bright light.',
      level: null,
      grantedSpells: [],
    },
  ],
  languages: [{ ref: 'my-homebrew/old-tongue', name: 'Old Tongue' }],
  variants: [
    {
      ref: 'my-homebrew/high-elf',
      name: 'High Elf',
      kind: 'lineage',
      features: [
        {
          ref: 'my-homebrew/trance',
          name: 'Trance',
          description: 'You do not need to sleep.',
          level: null,
          grantedSpells: [
            {
              spell: 'my-homebrew/starfall',
              name: 'Starfall',
              grantLevel: 5,
              replaceable: false,
            },
            {
              spell: 'my-homebrew/word-of-light',
              name: 'Word of Light',
              grantLevel: null,
              replaceable: true,
            },
          ],
        },
      ],
    },
  ],
};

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

  it('shows the species traits, size, speed and languages', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('species', 'my-homebrew/elf');
    fixture.componentRef.setInput('detail', detail);
    await fixture.whenStable();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Darkvision');
    expect(text).toContain('You can see in dim light');
    expect(text).toContain('30 ft');
    expect(text).toContain('Old Tongue');
  });

  it('shows the selected variant and its granted spells with grant levels', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('species', 'my-homebrew/elf');
    fixture.componentRef.setInput('variant', 'my-homebrew/high-elf');
    fixture.componentRef.setInput('detail', detail);
    await fixture.whenStable();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Trance');
    expect(text).toContain('You do not need to sleep.');
    expect(text).toContain('Starfall');
    expect(text).toContain('From level 5');
    expect(text).toContain('Word of Light');
    expect(text).toContain('Innate');
    expect(text).toContain('Replaceable');
    expect(fixture.componentInstance.grantedSpells()).toHaveLength(2);
  });

  it('asks for a species before showing traits', async () => {
    const fixture = await create();
    await fixture.whenStable();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Choose a species to see its traits.');
  });

  it('says when the chosen species is no longer in an installed pack', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('species', 'missing-pack/elf');
    await fixture.whenStable();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('not in an installed pack');
  });

  it('names the size in the UI language', async () => {
    const fixture = await create();
    await TestBed.inject(LocaleService).setLocale('es');
    fixture.componentRef.setInput('species', 'my-homebrew/elf');
    fixture.componentRef.setInput('detail', detail);
    await fixture.whenStable();

    expect(fixture.componentInstance.sizeLabel('medium')).toBe('Mediano');
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Mediano');
  });
});
