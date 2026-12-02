import { TestBed } from '@angular/core/testing';

import type { FeatureDetail } from '@/models/Character';

import { CharacterCreatorClassFeatures } from './character-creator-class-features';

function feature(overrides: Partial<FeatureDetail> = {}): FeatureDetail {
  return {
    ref: 'pack/wizard-spellcasting',
    name: 'Spellcasting',
    description:
      'You can change your list of prepared spells when you finish a Long Rest.',
    level: 1,
    grantedSpells: [],
    choices: [],
    ...overrides,
  };
}

describe('CharacterCreatorClassFeatures', () => {
  const create = async (features: FeatureDetail[]) => {
    await TestBed.configureTestingModule({
      imports: [CharacterCreatorClassFeatures],
    }).compileComponents();

    const fixture = TestBed.createComponent(CharacterCreatorClassFeatures);
    fixture.componentRef.setInput('features', features);
    await fixture.whenStable();
    return fixture;
  };

  const textOf = (fixture: Awaited<ReturnType<typeof create>>): string =>
    (fixture.nativeElement as HTMLElement).textContent ?? '';

  it('renders a feature with no choices', async () => {
    const fixture = await create([feature()]);

    const text = textOf(fixture);
    expect(text).toContain('Spellcasting');
    expect(text).toContain('when you finish a Long Rest');
  });

  it('reveals the prose as labelled sections when opened', async () => {
    const fixture = await create([
      feature({ description: 'The first rule.\n\nAt Higher Levels. The rule grows.' }),
    ]);
    const element = fixture.nativeElement as HTMLElement;
    const head = element.querySelector<HTMLButtonElement>('.feature-head');
    const prose = element.querySelector<HTMLElement>('.prose');

    expect(head?.getAttribute('aria-expanded')).toBe('false');
    expect(prose?.hidden).toBe(true);

    head?.click();
    await fixture.whenStable();

    expect(head?.getAttribute('aria-expanded')).toBe('true');
    expect(prose?.hidden).toBe(false);
    expect(element.querySelectorAll('.prose-section')).toHaveLength(2);
    expect(element.querySelector('.prose-label')?.textContent).toContain(
      'At Higher Levels',
    );
  });

  it('leaves a feature with choices to the picker', async () => {
    const fixture = await create([
      feature({
        ref: 'pack/divine-order',
        name: 'Divine Order',
        choices: [
          {
            key: 'order',
            kind: 'feature_option',
            choose: 1,
            counts: [],
            options: [],
          },
        ],
      }),
    ]);

    expect(textOf(fixture)).not.toContain('Divine Order');
  });

  it('says once when a class declares no features', async () => {
    const fixture = await create([]);

    expect(textOf(fixture)).toContain('This class declares no feature text.');
  });
});
