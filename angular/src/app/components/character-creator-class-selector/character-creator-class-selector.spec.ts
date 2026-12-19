import { TestBed } from '@angular/core/testing';

import type { ClassChoice } from '@/models/Character';

import { CharacterCreatorClassSelector } from './character-creator-class-selector';

describe('CharacterCreatorClassSelector', () => {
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
      subclasses: [
        {
          ref: 'my-homebrew/champion',
          name: 'Champion',
          unlockLevel: 3,
          skills: [],
          tools: [],
          grantedSpells: [],
          spellcastingAbility: null,
          cantripCounts: [],
          preparedCounts: [],
          spellSlots: [],
          spells: [],
        },
      ],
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

  const create = async () => {
    await TestBed.configureTestingModule({
      imports: [CharacterCreatorClassSelector],
    }).compileComponents();

    const fixture = TestBed.createComponent(CharacterCreatorClassSelector);
    fixture.componentRef.setInput('classes', classes);
    fixture.componentRef.setInput('characterLevel', 1);
    await fixture.whenStable();
    return fixture;
  };

  it('reports the chosen class object', async () => {
    const fixture = await create();
    let emitted: ClassChoice | null | undefined;
    fixture.componentInstance.classChanged.subscribe((value) => (emitted = value));

    fixture.componentInstance.choose('my-homebrew/fighter');

    expect(emitted).toEqual(classes[0]);
  });

  it('emits nothing for a class the content does not have', async () => {
    const fixture = await create();
    let emitted: ClassChoice | null | undefined;
    fixture.componentInstance.classChanged.subscribe((value) => (emitted = value));

    fixture.componentInstance.choose('my-homebrew/bard');

    expect(emitted).toBeNull();
  });

  it('offers only the subclasses of the chosen class at that level', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('selected', 'my-homebrew/fighter');
    await fixture.whenStable();
    expect(fixture.componentInstance.subclasses()).toEqual([]);
    expect(fixture.componentInstance.subclassUnlockLevel()).toBe(3);

    fixture.componentRef.setInput('level', 3);
    await fixture.whenStable();
    expect(fixture.componentInstance.subclasses()).toEqual(classes[0].subclasses);
    expect(fixture.componentInstance.subclassUnlockLevel()).toBeNull();
  });

  it('reports a valid class level and ignores one out of range', async () => {
    const fixture = await create();
    const emitted: number[] = [];
    fixture.componentInstance.levelChanged.subscribe((value) => emitted.push(value));

    fixture.componentInstance.setLevel('7');
    fixture.componentInstance.setLevel('0');
    fixture.componentInstance.setLevel('21');
    fixture.componentInstance.setLevel('two');

    expect(emitted).toEqual([7]);
  });

  it('names its row and reports a removal', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('heading', 'Class 2');
    fixture.componentRef.setInput('removable', true);
    let removed = false;
    fixture.componentInstance.removed.subscribe(() => (removed = true));
    await fixture.whenStable();

    expect(fixture.nativeElement.textContent).toContain('Class 2');

    fixture.componentInstance.remove();

    expect(removed).toBe(true);
  });
});
