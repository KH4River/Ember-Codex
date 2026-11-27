import { TestBed } from '@angular/core/testing';

import type {
  BackgroundChoice,
  CharacterAbility,
  ContentChoice,
} from '@/models/Character';

import { CharacterCreatorBackground } from './character-creator-background';

describe('CharacterCreatorBackground', () => {
  const backgrounds: BackgroundChoice[] = [
    { ref: 'my-homebrew/wayfarer', name: 'Wayfarer' },
  ];
  const originFeatChoices: ContentChoice[] = [
    { ref: 'my-homebrew/alert', name: 'Alert' },
  ];
  const abilities: CharacterAbility[] = [
    { ability: 'STR', base: 10, proficient: true },
    { ability: 'DEX', base: 10, proficient: false },
    { ability: 'CON', base: 10, proficient: false },
    { ability: 'INT', base: 10, proficient: false },
    { ability: 'WIS', base: 10, proficient: false },
    { ability: 'CHA', base: 10, proficient: false },
  ];

  const create = async () => {
    await TestBed.configureTestingModule({
      imports: [CharacterCreatorBackground],
    }).compileComponents();

    const fixture = TestBed.createComponent(CharacterCreatorBackground);
    fixture.componentRef.setInput('backgrounds', backgrounds);
    fixture.componentRef.setInput('background', 'my-homebrew/wayfarer');
    fixture.componentRef.setInput('abilities', abilities);
    fixture.componentRef.setInput('backgroundAbilities', ['DEX', 'CON', 'WIS']);
    fixture.componentRef.setInput('originFeatChoices', originFeatChoices);
    fixture.componentRef.setInput('backgroundAsi', []);
    fixture.componentRef.setInput('originFeats', []);
    await fixture.whenStable();
    return fixture;
  };

  it('reports the chosen background', async () => {
    const fixture = await create();
    let emitted: string | undefined;
    fixture.componentInstance.backgroundChanged.subscribe((value) => (emitted = value));

    fixture.componentInstance.choseBackground('my-homebrew/wayfarer');

    expect(emitted).toBe('my-homebrew/wayfarer');
  });

  it('emits a +1 bonus for a chosen background ability', async () => {
    const fixture = await create();
    let emitted: unknown;
    fixture.componentInstance.backgroundAsiChanged.subscribe((value) => (emitted = value));

    fixture.componentInstance.toggleBackgroundAbility('DEX', true);

    expect(emitted).toEqual([{ ability: 'DEX', bonus: 1 }]);
  });

  it('refuses a fourth background bonus', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('backgroundAsi', [
      { ability: 'DEX', bonus: 1 },
      { ability: 'CON', bonus: 1 },
      { ability: 'WIS', bonus: 1 },
    ]);
    await fixture.whenStable();
    let emitted = false;
    fixture.componentInstance.backgroundAsiChanged.subscribe(() => (emitted = true));

    fixture.componentInstance.toggleBackgroundAbility('INT', true);

    expect(emitted).toBe(false);
  });

  it('turns one of three chosen abilities into the +2 without allowing another', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('backgroundAsi', [
      { ability: 'DEX', bonus: 1 },
      { ability: 'CON', bonus: 1 },
      { ability: 'WIS', bonus: 1 },
    ]);
    await fixture.whenStable();
    const emitted: unknown[] = [];
    fixture.componentInstance.backgroundAsiChanged.subscribe((value) => emitted.push(value));

    fixture.componentInstance.setDistribution('2/1/1');
    expect(emitted[0]).toEqual([
      { ability: 'DEX', bonus: 2 },
      { ability: 'CON', bonus: 1 },
      { ability: 'WIS', bonus: 1 },
    ]);

    fixture.componentInstance.setPlusTwo('CON');
    expect(emitted[1]).toEqual([
      { ability: 'DEX', bonus: 1 },
      { ability: 'CON', bonus: 2 },
      { ability: 'WIS', bonus: 1 },
    ]);
  });

  it('refuses a background bonus that would rise above 20', async () => {
    const fixture = await create();
    fixture.componentRef.setInput(
      'abilities',
      abilities.map((entry) => (entry.ability === 'DEX' ? { ...entry, base: 20 } : entry)),
    );
    await fixture.whenStable();
    let emitted = false;
    fixture.componentInstance.backgroundAsiChanged.subscribe(() => (emitted = true));

    fixture.componentInstance.toggleBackgroundAbility('DEX', true);

    expect(emitted).toBe(false);
    expect(fixture.componentInstance.warning()).toContain('20');
  });

  it('picks a +2 the cap allows when the preferred ability cannot take it', async () => {
    const fixture = await create();
    fixture.componentRef.setInput(
      'abilities',
      abilities.map((entry) => (entry.ability === 'DEX' ? { ...entry, base: 19 } : entry)),
    );
    fixture.componentRef.setInput('backgroundAsi', [
      { ability: 'DEX', bonus: 1 },
      { ability: 'CON', bonus: 1 },
      { ability: 'WIS', bonus: 1 },
    ]);
    await fixture.whenStable();
    const emitted: unknown[] = [];
    fixture.componentInstance.backgroundAsiChanged.subscribe((value) => emitted.push(value));

    fixture.componentInstance.setDistribution('2/1/1');

    expect(emitted[0]).toEqual([
      { ability: 'DEX', bonus: 1 },
      { ability: 'CON', bonus: 2 },
      { ability: 'WIS', bonus: 1 },
    ]);
  });

  it('refuses a +2 when every chosen ability is already 20', async () => {
    const fixture = await create();
    fixture.componentRef.setInput(
      'abilities',
      abilities.map((entry) =>
        entry.ability === 'DEX' || entry.ability === 'CON' || entry.ability === 'WIS'
          ? { ...entry, base: 20 }
          : entry,
      ),
    );
    fixture.componentRef.setInput('backgroundAsi', [
      { ability: 'DEX', bonus: 1 },
      { ability: 'CON', bonus: 1 },
      { ability: 'WIS', bonus: 1 },
    ]);
    await fixture.whenStable();
    let emitted = false;
    fixture.componentInstance.backgroundAsiChanged.subscribe(() => (emitted = true));

    fixture.componentInstance.setDistribution('2/1/1');

    expect(emitted).toBe(false);
    expect(fixture.componentInstance.warning()).toContain('20');
  });

  it('reports the Origin feat from the background pool', async () => {
    const fixture = await create();
    let emitted: unknown;
    fixture.componentInstance.originFeatsChanged.subscribe((value) => (emitted = value));

    fixture.componentInstance.choseOriginFeat('my-homebrew/alert');

    expect(emitted).toEqual([{ feat: 'my-homebrew/alert', origin: 'background' }]);
  });

  it('shows the fixed skill and tool grants the background applies', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('grantedSkills', [
      { ref: 'my-homebrew/skyriding', name: 'Skyriding' },
    ]);
    fixture.componentRef.setInput('grantedTools', [
      { ref: 'my-homebrew/smiths-tools', name: "Smith's Tools" },
    ]);
    await fixture.whenStable();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Skyriding');
    expect(text).toContain("Smith's Tools");
    expect(text).toContain('These proficiencies come from the background.');
  });

  it('shows the background features and languages', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('features', [
      {
        ref: 'my-homebrew/roadwise',
        name: 'Roadwise',
        description: 'You gain a knack for reading roads and maps.',
        level: null,
        grantedSpells: [],
      },
    ]);
    fixture.componentRef.setInput('languages', [
      { ref: 'my-homebrew/old-tongue', name: 'Old Tongue' },
    ]);
    await fixture.whenStable();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Roadwise');
    expect(text).toContain('reading roads and maps');
    expect(text).toContain('Old Tongue');
  });

  it('gives an empty state when the background lists no features or languages', async () => {
    const fixture = await create();
    await fixture.whenStable();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('This background lists no features.');
    expect(text).toContain('This background lists no languages.');
  });
});
