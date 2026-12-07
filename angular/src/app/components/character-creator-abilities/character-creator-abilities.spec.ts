import { TestBed } from '@angular/core/testing';

import { AbilitiesService } from '@/data/abilities.service';
import type { AbilityMethod, CharacterAbility } from '@/models/Character';

import { CharacterCreatorAbilities } from './character-creator-abilities';

const scores: CharacterAbility[] = [
  { ability: 'STR', base: 15, proficient: true },
  { ability: 'DEX', base: 14, proficient: false },
];

const standardScores: CharacterAbility[] = [
  { ability: 'STR', base: 15, proficient: true },
  { ability: 'DEX', base: 14, proficient: false },
  { ability: 'CON', base: 13, proficient: false },
  { ability: 'INT', base: 12, proficient: false },
  { ability: 'WIS', base: 10, proficient: false },
  { ability: 'CHA', base: 8, proficient: false },
];

describe('CharacterCreatorAbilities', () => {
  const create = async (
    list: CharacterAbility[],
    method?: AbilityMethod,
  ) => {
    await TestBed.configureTestingModule({
      imports: [CharacterCreatorAbilities],
      providers: [
        { provide: AbilitiesService, useValue: { list: async () => [] } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(CharacterCreatorAbilities);
    fixture.componentRef.setInput('abilities', list);
    if (method !== undefined) fixture.componentRef.setInput('method', method);
    await fixture.whenStable();
    return fixture;
  };

  it('renders the ability names the database returns', async () => {
    await TestBed.configureTestingModule({
      imports: [CharacterCreatorAbilities],
      providers: [
        {
          provide: AbilitiesService,
          useValue: {
            list: async () => [
              { id: 1, code: 'STR', name: 'Strength' },
              { id: 2, code: 'DEX', name: 'Dexterity' },
            ],
          },
        },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(CharacterCreatorAbilities);
    fixture.componentRef.setInput('abilities', scores);
    await fixture.whenStable();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Strength');
    expect(text).toContain('DEX');
  });

  it('reports a database failure instead of hiding it', async () => {
    await TestBed.configureTestingModule({
      imports: [CharacterCreatorAbilities],
      providers: [
        { provide: AbilitiesService, useValue: { list: async () => Promise.reject(new Error('no connection')) } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(CharacterCreatorAbilities);
    fixture.componentRef.setInput('abilities', scores);
    await fixture.whenStable();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('no connection');
  });

  it('emits the whole score list when one score changes', async () => {
    const fixture = await create(scores);
    let emitted: CharacterAbility[] | undefined;
    fixture.componentInstance.abilitiesChanged.subscribe((value) => (emitted = value));

    fixture.componentInstance.setBase(scores[0], '17');

    expect(emitted).toEqual([
      { ability: 'STR', base: 17, proficient: true },
      { ability: 'DEX', base: 14, proficient: false },
    ]);
  });

  it('pulls a manual score above 20 back to the cap', async () => {
    const fixture = await create(scores);
    let emitted: CharacterAbility[] | undefined;
    fixture.componentInstance.abilitiesChanged.subscribe((value) => (emitted = value));

    fixture.componentInstance.setBase(scores[0], '25');

    expect(emitted?.[0].base).toBe(20);
  });

  it('leaves room for a background bonus under the 20 cap', async () => {
    const fixture = await create(scores);
    fixture.componentRef.setInput('backgroundAsi', [{ ability: 'STR', bonus: 2 }]);
    await fixture.whenStable();
    let emitted: CharacterAbility[] | undefined;
    fixture.componentInstance.abilitiesChanged.subscribe((value) => (emitted = value));

    fixture.componentInstance.setBase(scores[0], '20');

    expect(emitted?.[0].base).toBe(18);
  });

  it('raises a manual score below 1 to the floor', async () => {
    const fixture = await create(scores);
    let emitted: CharacterAbility[] | undefined;
    fixture.componentInstance.abilitiesChanged.subscribe((value) => (emitted = value));

    fixture.componentInstance.setBase(scores[0], '0');

    expect(emitted?.[0].base).toBe(1);
  });

  it('shows the assigned value in each standard-array select', async () => {
    const fixture = await create(standardScores, 'standard');
    const selects = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLSelectElement>(
        'select.score-select',
      ),
    );

    expect(selects.map((select) => select.value)).toEqual([
      '15',
      '14',
      '13',
      '12',
      '10',
      '8',
    ]);
  });

  it('uses each standard array value once by swapping two abilities', async () => {
    const fixture = await create(standardScores, 'standard');
    let emitted: CharacterAbility[] | undefined;
    fixture.componentInstance.abilitiesChanged.subscribe((value) => (emitted = value));

    fixture.componentInstance.setStandardValue(standardScores[0], '8');

    expect(emitted?.[0]).toEqual({ ability: 'STR', base: 8, proficient: true });
    expect(emitted?.[5]).toEqual({ ability: 'CHA', base: 15, proficient: false });
  });

  it('refuses a point-buy step the budget cannot pay for', async () => {
    const spent: CharacterAbility[] = [
      { ability: 'STR', base: 15, proficient: true },
      { ability: 'DEX', base: 15, proficient: false },
      { ability: 'CON', base: 15, proficient: false },
      { ability: 'INT', base: 8, proficient: false },
      { ability: 'WIS', base: 8, proficient: false },
      { ability: 'CHA', base: 8, proficient: false },
    ];
    const fixture = await create(spent, 'point-buy');
    let emitted = false;
    fixture.componentInstance.abilitiesChanged.subscribe(() => (emitted = true));

    fixture.componentInstance.changePointBuy(spent[3], 1);

    expect(emitted).toBe(false);
  });

  it('spends the remaining points before refusing the next step', async () => {
    const nearlySpent: CharacterAbility[] = [
      { ability: 'STR', base: 15, proficient: true },
      { ability: 'DEX', base: 14, proficient: false },
      { ability: 'CON', base: 14, proficient: false },
      { ability: 'INT', base: 8, proficient: false },
      { ability: 'WIS', base: 8, proficient: false },
      { ability: 'CHA', base: 8, proficient: false },
    ];
    const fixture = await create(nearlySpent, 'point-buy');
    const emitted: CharacterAbility[][] = [];
    fixture.componentInstance.abilitiesChanged.subscribe((value) => {
      emitted.push(value);
      fixture.componentRef.setInput('abilities', value);
    });

    fixture.componentInstance.changePointBuy(nearlySpent[1], 1);
    fixture.componentInstance.changePointBuy(nearlySpent[2], 1);
    fixture.componentInstance.changePointBuy(nearlySpent[3], 1);

    expect(emitted).toHaveLength(2);
  });

  it('resets an unusable spread when the standard array is chosen', async () => {
    const fixture = await create(
      standardScores.map((entry) => ({ ...entry, base: 3 })),
    );
    const methods: AbilityMethod[] = [];
    let emitted: CharacterAbility[] | undefined;
    fixture.componentInstance.methodChanged.subscribe((value) => methods.push(value));
    fixture.componentInstance.abilitiesChanged.subscribe((value) => (emitted = value));

    fixture.componentInstance.setMethod('standard');

    expect(methods).toEqual(['standard']);
    expect(emitted?.map((entry) => entry.base)).toEqual([15, 14, 13, 12, 10, 8]);
  });

  it('shows the final score after the background and ASI bonuses', async () => {
    const fixture = await create(standardScores);
    fixture.componentRef.setInput('backgroundAsi', [{ ability: 'STR', bonus: 2 }]);
    fixture.componentRef.setInput('asiBonuses', [
      { class: 'pack/fighter', level: 4, pickNo: 1, ability: 'STR', bonus: 1 },
    ]);
    await fixture.whenStable();
    const component = fixture.componentInstance;

    expect(component.backgroundBonusOf('STR')).toBe(2);
    expect(component.asiBonusOf('STR')).toBe(1);
    expect(component.finalScore(standardScores[0])).toBe(18);
    expect(component.modifier(component.finalScore(standardScores[0]))).toBe('+4');
  });

  it('fills all six scores from a roll and still accepts an edit', async () => {
    const fixture = await create(standardScores);
    let emitted: CharacterAbility[] | undefined;
    fixture.componentInstance.abilitiesChanged.subscribe((value) => (emitted = value));
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.999);

    fixture.componentInstance.roll();
    random.mockRestore();

    expect(emitted?.map((entry) => entry.base)).toEqual([18, 18, 18, 18, 18, 18]);

    fixture.componentRef.setInput('abilities', emitted);
    fixture.componentInstance.setBase(standardScores[0], '12');
    expect(emitted?.[0].base).toBe(12);
  });
});
