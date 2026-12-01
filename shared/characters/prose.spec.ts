import { proseSections } from './prose';

describe('proseSections', () => {
  it('labels an SRD upgrade paragraph and keeps the paragraph after it', () => {
    const sections = proseSections(
      'A mote of fire darts to the target.\n\nCantrip Upgrade. The damage increases at 5th, 11th and 17th level.',
    );

    expect(sections).toEqual([
      { label: null, body: 'A mote of fire darts to the target.' },
      {
        label: 'Cantrip Upgrade',
        body: 'The damage increases at 5th, 11th and 17th level.',
      },
    ]);
  });

  it('keeps a two-paragraph homebrew description as paragraphs', () => {
    const sections = proseSections('The thread pulls taut.\n\nA creature that holds it feels the tug.');

    expect(sections.map((section) => section.label)).toEqual([null, null]);
    expect(sections.map((section) => section.body)).toEqual([
      'The thread pulls taut.',
      'A creature that holds it feels the tug.',
    ]);
  });

  it('labels a component line and keeps the material after it', () => {
    const sections = proseSections(
      'A mote of fire darts to the target.\n\nMaterial: A pinch of sulphur.',
    );

    expect(sections[1]).toEqual({
      label: 'Material',
      body: 'A pinch of sulphur.',
    });
  });

  it('returns nothing for absent or blank prose', () => {
    expect(proseSections(null)).toEqual([]);
    expect(proseSections('   ')).toEqual([]);
  });

  it('does not turn a long first sentence into a label', () => {
    const sections = proseSections('The target must succeed on a dexterity saving throw or take 1d8 damage.');

    expect(sections).toEqual([
      {
        label: null,
        body: 'The target must succeed on a dexterity saving throw or take 1d8 damage.',
      },
    ]);
  });
});
