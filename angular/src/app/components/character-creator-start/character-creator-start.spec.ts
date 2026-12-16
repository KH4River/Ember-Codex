import { TestBed } from '@angular/core/testing';

import type { CreationMode } from '@/characters/creationSummary';
import { CharacterCreatorStart } from './character-creator-start';

describe('CharacterCreatorStart', () => {
  const create = async (hasPremades = true) => {
    await TestBed.configureTestingModule({
      imports: [CharacterCreatorStart],
    }).compileComponents();

    const fixture = TestBed.createComponent(CharacterCreatorStart);
    fixture.componentRef.setInput('hasPremades', hasPremades);
    await fixture.whenStable();
    return fixture;
  };

  it('reports the step-by-step mode', async () => {
    const fixture = await create();
    let emitted: CreationMode | undefined;
    fixture.componentInstance.modeChosen.subscribe((value) => (emitted = value));

    fixture.componentInstance.choose('step-by-step');

    expect(emitted).toBe('step-by-step');
  });

  it('reports the quick-build mode', async () => {
    const fixture = await create();
    let emitted: CreationMode | undefined;
    fixture.componentInstance.modeChosen.subscribe((value) => (emitted = value));

    fixture.componentInstance.choose('quick-build');

    expect(emitted).toBe('quick-build');
  });

  it('reports the premade mode when a pack supplies one', async () => {
    const fixture = await create();
    let emitted: CreationMode | undefined;
    fixture.componentInstance.modeChosen.subscribe((value) => (emitted = value));

    fixture.componentInstance.choose('premade');

    expect(emitted).toBe('premade');
  });

  it('keeps premade unavailable when no pack supplies one', async () => {
    const fixture = await create(false);
    let emitted: CreationMode | undefined;
    fixture.componentInstance.modeChosen.subscribe((value) => (emitted = value));

    fixture.componentInstance.choose('premade');

    expect(emitted).toBeUndefined();
    expect(fixture.nativeElement.textContent).toContain('No installed pack');
  });
});
