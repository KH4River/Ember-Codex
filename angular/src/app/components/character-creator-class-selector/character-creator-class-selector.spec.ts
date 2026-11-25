import { TestBed } from '@angular/core/testing';

import type { ClassChoice } from '@/models/Character';

import { CharacterCreatorClassSelector } from './character-creator-class-selector';

describe('CharacterCreatorClassSelector', () => {
  const classes: ClassChoice[] = [
    { ref: 'my-homebrew/fighter', name: 'Fighter', hitDie: 10, subclasses: [] },
  ];

  it('reports the chosen class object', async () => {
    await TestBed.configureTestingModule({
      imports: [CharacterCreatorClassSelector],
    }).compileComponents();

    const fixture = TestBed.createComponent(CharacterCreatorClassSelector);
    fixture.componentRef.setInput('classes', classes);
    await fixture.whenStable();

    let emitted: ClassChoice | null | undefined;
    fixture.componentInstance.classChanged.subscribe((value) => (emitted = value));

    fixture.componentInstance.choose('my-homebrew/fighter');

    expect(emitted).toEqual(classes[0]);
  });
});
