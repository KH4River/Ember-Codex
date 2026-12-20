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

  it('shows the text of the pressed feature as labelled sections', async () => {
    const fixture = await create([
      feature(),
      feature({
        ref: 'pack/ritual',
        name: 'Ritual Adept',
        level: 2,
        description: 'The first rule.\n\nAt Higher Levels. The rule grows.',
      }),
    ]);
    const element = fixture.nativeElement as HTMLElement;
    const rows = element.querySelectorAll<HTMLButtonElement>('.feature-head');

    expect(rows[0].getAttribute('aria-pressed')).toBe('true');
    expect(element.querySelector('.prose')?.textContent).toContain('Long Rest');

    rows[1].click();
    await fixture.whenStable();

    expect(rows[1].getAttribute('aria-pressed')).toBe('true');
    expect(rows[1].textContent).toContain('Level 2');
    expect(element.querySelectorAll('.prose-section')).toHaveLength(2);
    expect(element.querySelector('.prose-label')?.textContent).toContain('At Higher Levels');
  });

  it('lists a feature that has choices, so its text has a place to be read', async () => {
    const fixture = await create([
      feature({
        ref: 'pack/divine-order',
        name: 'Divine Order',
        choices: [{ key: 'order', kind: 'feature_option', choose: 1, counts: [], options: [] }],
      }),
    ]);

    expect(textOf(fixture)).toContain('Divine Order');
  });

  it('says once when a class declares no features', async () => {
    const fixture = await create([]);

    expect(textOf(fixture)).toContain('This class declares no feature text.');
  });
});
