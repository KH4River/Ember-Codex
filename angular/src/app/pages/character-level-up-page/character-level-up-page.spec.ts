import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { emptyContent } from '@/characters/creationSources';
import { emptyCharacter } from '@/characters/emptyCharacter';
import { CharactersService } from '@/characters/characters.service';
import type { Character, ClassChoice, ClassOptions } from '@/models/Character';

import { CharacterLevelUpPage } from './character-level-up-page';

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
  weaponCategories: [],
  armourTypes: [],
  multiclassPrereqs: [],
  spellcastingAbility: null,
  castingProgression: 'none',
  features: [],
};

const options: ClassOptions = {
  feats: [],
  spells: [],
  weapons: [],
  invocations: [],
};

function baseCharacter(overrides: Partial<Character> = {}): Character {
  const base = emptyCharacter('test-uuid', 'Tester');
  return {
    ...base,
    abilities: base.abilities.map((entry) => {
      if (entry.ability !== 'CON') return entry;
      return { ...entry, base: 14 };
    }),
    classes: [{ class: fighter.ref, level: 1, subclass: null }],
    ...overrides,
  };
}

describe('CharacterLevelUpPage', () => {
  let component: CharacterLevelUpPage;
  let fixture: ComponentFixture<CharacterLevelUpPage>;
  let loaded: Character;
  let installed: ClassChoice;
  let pool: ClassOptions;

  const characters = {
    load: vi.fn(async () => loaded),
    listClasses: vi.fn(async () => [installed]),
    listClassOptions: vi.fn(async () => pool),
    getSpeciesDetail: vi.fn(async () => null),
    listCreationContent: vi.fn(async () => emptyContent()),
    save: vi.fn(async (character: Character) => character.uuid),
  };

  beforeEach(async () => {
    loaded = baseCharacter();
    installed = fighter;
    pool = options;
    characters.load.mockClear();
    characters.save.mockClear();
    await TestBed.configureTestingModule({
      imports: [CharacterLevelUpPage],
      providers: [
        provideRouter([]),
        { provide: CharactersService, useValue: characters },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(CharacterLevelUpPage);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('uuid', loaded.uuid);
    await fixture.whenStable();
  });

  it('shows the fixed hit points the new level adds', () => {
    expect(component.plan()?.toLevel).toBe(2);
    expect(component.hpGain()).toBe(8);
    expect(component.canReview()).toBe(true);
  });

  it('writes nothing until the review step is opened', async () => {
    await component.confirm();

    expect(characters.save).not.toHaveBeenCalled();
  });

  it('writes on confirm and lands on the sheet', async () => {
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    component.review();
    expect(component.reviewing()).toBe(true);
    expect(characters.save).not.toHaveBeenCalled();

    await component.confirm();

    expect(characters.save).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(['/characters', loaded.uuid, 'sheet']);
  });

  it('refuses a character that is already level 20', async () => {
    loaded = baseCharacter({
      classes: [{ class: fighter.ref, level: 20, subclass: null }],
    });
    fixture.componentRef.setInput('uuid', loaded.uuid);
    await component.reload();

    expect(component.plan()?.problems).toContain(
      'a character cannot rise above level 20',
    );
    expect(component.canReview()).toBe(false);
    component.review();
    expect(component.reviewing()).toBe(false);
  });

  it('does not offer a rolled level without a valid roll', async () => {
    loaded = baseCharacter({
      rules: { ...baseCharacter().rules, hpType: 'rolled' },
    });
    fixture.componentRef.setInput('uuid', loaded.uuid);
    await component.reload();

    expect(component.canReview()).toBe(false);
    component.setHpRoll('7');
    expect(component.hpGain()).toBe(9);
    expect(component.canReview()).toBe(true);
  });

  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;

  async function open(choice: ClassChoice, from: ClassOptions, character = baseCharacter()) {
    installed = choice;
    pool = from;
    loaded = character;
    await component.reload();
    await fixture.whenStable();
  }

  async function choose(index: number, value: string): Promise<void> {
    const select = root().querySelectorAll('select')[index]!;
    select.value = value;
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
  }

  const box = (name: string): HTMLInputElement =>
    root().querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)!;

  async function tick(name: string): Promise<void> {
    box(name).click();
    await fixture.whenStable();
  }

  async function confirmed(): Promise<Character> {
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    component.review();
    await component.confirm();
    return characters.save.mock.lastCall![0];
  }

  const soldier: ClassChoice = {
    ...fighter,
    grantSlots: [
      { level: 2, kind: 'weapon_mastery', opens: 1 },
      { level: 2, kind: 'asi_or_feat', opens: 1 },
    ],
  };
  const armoury = {
    ...options,
    weapons: [{ ref: 'test/longsword', name: 'Longsword' }],
  } as unknown as ClassOptions;

  it('shows one section at a time and lists what changes', async () => {
    await open(soldier, armoury);
    const visible = () => root().querySelectorAll('.step-body > section:not([hidden])');
    expect(visible()).toHaveLength(1);
    expect(root().querySelectorAll('.change-rows > div').length).toBeGreaterThan(0);

    component.next();
    await fixture.whenStable();

    expect(component.section()).toBe('hp');
    expect(visible()).toHaveLength(1);
  });

  it('offers the two shapes of an ability score increase', async () => {
    await open(soldier, armoury);

    await choose(1, '__asi');

    expect(root().querySelectorAll('button.mode')).toHaveLength(2);
  });

  it('saves every pick the level opens', async () => {
    await open(soldier, armoury);

    await choose(0, 'test/longsword');
    await choose(1, '__asi');
    root().querySelector<HTMLButtonElement>('button.mode')?.click();
    await fixture.whenStable();
    const saved = await confirmed();

    expect(saved.grantPicks.map((pick) => pick.kind)).toEqual(['weapon_mastery', 'asi_or_feat']);
    expect(saved.asiBonuses.map((entry) => entry.bonus)).toEqual([2]);
  });

  const seer: ClassChoice = {
    ...fighter,
    preparedCounts: [
      { level: 1, maxPrepared: 1 },
      { level: 2, maxPrepared: 3 },
    ],
    spellSlots: [{ level: 1, slotLevel: 1, count: 2 }],
    spellcastingAbility: 'WIS',
    castingProgression: 'full',
  };
  const prayers = {
    ...options,
    spells: ['Aid', 'Bane', 'Calm'].map((name) => ({
      ref: `test/${name}`,
      name,
      level: 1,
      concentration: false,
      ritual: false,
      components: '',
      description: null,
    })),
  } as unknown as ClassOptions;
  const praying = () =>
    baseCharacter({
      spells: [{ spell: 'test/Aid', class: fighter.ref, prepared: true, inSpellbook: false }],
    });

  it('saves every spell ticked', async () => {
    await open(seer, prayers, praying());

    await tick('Bane');
    await tick('Calm');
    const saved = await confirmed();

    expect(saved.spells.map((row) => row.spell)).toEqual(['test/Aid', 'test/Bane', 'test/Calm']);
  });

  it('searches the subclasses and saves the one chosen', async () => {
    const champion = {
      ref: 'test/champion',
      name: 'Champion',
      unlockLevel: 2,
      skills: [],
      tools: [],
      grantedSpells: [],
      features: [],
    } as unknown as ClassChoice['subclasses'][number];
    await open(
      { ...fighter, subclasses: [champion, { ...champion, ref: 'test/thief', name: 'Thief' }] },
      options,
    );
    root().querySelector<HTMLElement>('.mat-mdc-select-trigger')!.click();
    await fixture.whenStable();
    const field = document.querySelector<HTMLInputElement>('app-list-search input')!;
    field.value = 'PION';
    field.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    const shown = [...document.querySelectorAll<HTMLElement>('mat-option')].filter(
      (option) => !option.hidden,
    );
    expect(shown.map((option) => option.textContent?.trim())).toEqual(['Champion']);

    shown[0].click();
    await fixture.whenStable();
    const saved = await confirmed();

    expect(saved.classes[0].subclass).toBe('test/champion');
  });

  it('lets one stored spell be replaced and saves the replacement', async () => {
    await open(seer, prayers, praying());

    expect(box('Aid').disabled).toBe(false);
    await tick('Aid');
    await tick('Bane');
    const saved = await confirmed();

    expect(saved.spells.map((row) => row.spell)).toEqual(['test/Bane']);
  });

  it('locks a stored spell again once another has been given up', async () => {
    const two = baseCharacter({
      spells: [
        { spell: 'test/Aid', class: fighter.ref, prepared: true, inSpellbook: false },
        { spell: 'test/Bane', class: fighter.ref, prepared: true, inSpellbook: false },
      ],
    });
    await open(seer, prayers, two);

    await tick('Aid');

    expect(box('Bane').disabled).toBe(true);
    expect(box('Aid').disabled).toBe(false);
  });
});
