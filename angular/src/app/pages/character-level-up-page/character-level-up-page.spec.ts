import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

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

  const characters = {
    load: vi.fn(async () => loaded),
    listClasses: vi.fn(async () => [fighter]),
    listClassOptions: vi.fn(async () => options),
    save: vi.fn(async (character: Character) => character.uuid),
  };

  beforeEach(async () => {
    loaded = baseCharacter();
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

  it('reviews before writing and writes only on confirm', async () => {
    component.review();
    expect(component.reviewing()).toBe(true);
    expect(characters.save).not.toHaveBeenCalled();

    await component.confirm();

    expect(characters.save).toHaveBeenCalledTimes(1);
    expect(component.snapshot()).toEqual(loaded);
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

  it('undoes the level-up with the stored snapshot', async () => {
    await component.confirm();
    const before = component.snapshot();

    await component.undo();

    expect(before).not.toBeNull();
    expect(characters.save).toHaveBeenLastCalledWith(before);
    expect(component.snapshot()).toBeNull();
  });
});
