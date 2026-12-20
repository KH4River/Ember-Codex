import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { SheetData } from '../models/Sheet';
import { feature, sheetWith, spell } from '../testing/sheet-fixture';
import { chosenOptionNames, conditionInfo, featureDetailLine, featureInfo, featureText, spellInfo, textInfo } from './sheetInfo';

const t = (message: MessageRef): string => translate(EN, message);

const style = feature({ ref: 'test/style', name: 'Style', description: 'Pick one.' });
const careful = feature({
  ref: 'test/careful',
  name: 'Careful',
  description: 'Saving Throws. Some creatures succeed.',
});

type Pick = SheetData['character']['featureChoices'][number];

const picked = (): SheetData => {
  const base = sheetWith();
  const picks = [
    { feature: 'test/style', payload: { feature: 'test/careful' } },
    { feature: 'test/style', payload: { valueText: 'test/distant' } },
  ] as Pick[];
  return sheetWith({
    character: { ...base.character, featureChoices: picks },
    features: [style, careful],
    metamagics: [
      { ref: 'test/distant', name: 'Distant' } as NonNullable<SheetData['metamagics']>[number],
    ],
  });
};

describe('textInfo', () => {
  it('has an empty body when there is no text', () => {
    expect(textInfo('Rage', null)).toEqual({ name: 'Rage', body: '', sections: [] });
  });
});

describe('conditionInfo', () => {
  it('names a condition with no row and says it has no text', () => {
    expect(conditionInfo(sheetWith(), 'x/dazed-mind', t)).toEqual({
      name: 'dazed mind',
      body: '',
      sections: [],
    });
  });
});

describe('spellInfo', () => {
  it('keeps the labelled sections', () => {
    const info = spellInfo(spell({ description: 'Text.\n\nAt Higher Levels. More.' }));
    expect(info.sections.map((section) => section.label)).toEqual([null, 'At Higher Levels']);
  });
});

describe('featureInfo', () => {
  it('reads the chosen option under its own title', () => {
    expect(featureInfo(picked(), style)).toEqual({
      name: 'Style',
      body: 'Pick one.',
      sections: [
        { label: 'Careful', body: '' },
        { label: 'Saving Throws', body: 'Some creatures succeed.' },
      ],
    });
  });
});

describe('featureText', () => {
  it('reads the chosen option, its labels kept', () => {
    expect(featureText(picked(), style)).toEqual([
      {
        title: 'Careful',
        sections: [{ label: 'Saving Throws', body: 'Some creatures succeed.' }],
      },
    ]);
  });

  it('reads the feature when nothing is chosen', () => {
    expect(featureText(sheetWith({ features: [style] }), style)).toEqual([
      { title: null, sections: [{ label: null, body: 'Pick one.' }] },
    ]);
  });

  it('lists the chosen options and Metamagics', () => {
    expect(chosenOptionNames(picked(), style)).toBe('Careful · Distant');
    expect(chosenOptionNames(sheetWith(), style)).toBe('');
  });

  it('says which feature a feature expands before its chosen options', () => {
    const widening = { ...style, expands: { ref: 'srd/style', name: 'Fighting Style' } };

    expect(featureDetailLine(picked(), widening, t)).toBe('Expands Fighting Style · Careful · Distant');
    expect(featureDetailLine(picked(), style, t)).toBe('Careful · Distant');
  });
});
