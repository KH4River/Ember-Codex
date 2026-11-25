import { TestBed } from '@angular/core/testing';

import { AbilitiesService } from '@/data/abilities.service';
import type { CharacterAbility } from '@/models/Character';

import { CharacterCreatorAbilities } from './character-creator-abilities';

const scores: CharacterAbility[] = [
  { ability: 'STR', base: 15, proficient: true },
  { ability: 'DEX', base: 14, proficient: false },
];

describe('CharacterCreatorAbilities', () => {
  const create = async (list: () => Promise<{ id: number; code: string; name: string }[]>) => {
    await TestBed.configureTestingModule({
      imports: [CharacterCreatorAbilities],
      providers: [{ provide: AbilitiesService, useValue: { list } }],
    }).compileComponents();

    const fixture = TestBed.createComponent(CharacterCreatorAbilities);
    fixture.componentRef.setInput('abilities', scores);
    await fixture.whenStable();
    return fixture;
  };

  it('renders the ability names the database returns', async () => {
    const fixture = await create(async () => [
      { id: 1, code: 'STR', name: 'Strength' },
      { id: 2, code: 'DEX', name: 'Dexterity' },
    ]);

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Strength');
    expect(text).toContain('DEX');
  });

  it('reports a database failure instead of hiding it', async () => {
    const fixture = await create(async () => Promise.reject(new Error('no connection')));

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('no connection');
  });

  it('emits the whole score list when one score changes', async () => {
    const fixture = await create(async () => []);
    let emitted: CharacterAbility[] | undefined;
    fixture.componentInstance.abilitiesChanged.subscribe((value) => (emitted = value));

    fixture.componentInstance.setBase(scores[0], '17');

    expect(emitted).toEqual([
      { ability: 'STR', base: 17, proficient: true },
      { ability: 'DEX', base: 14, proficient: false },
    ]);
  });
});
