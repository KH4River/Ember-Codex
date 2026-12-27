import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import { EN } from '../i18n/en';
import { ES } from '../i18n/es';
import { translate, type MessageRef } from '../i18n/messages';
import type { SheetData } from '../models/Sheet';
import { NodeSqlitePort } from '../testing/node-sqlite.port';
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

  it('explains every standard condition in Spanish', async () => {
    const port = new NodeSqlitePort();
    await port.open();
    await runMigrations(port, MIGRATIONS);
    const rows = await port.all<{ ref: string; name: string; description: string }>(
      'SELECT slug AS ref, name, description FROM condition WHERE source_id IS NULL',
    );
    await port.close();
    const spanish = (message: MessageRef): string => translate(ES, message);
    const sheet = sheetWith({ conditionContent: rows });

    expect(rows.length).toBe(15);
    for (const { ref, description } of rows) {
      expect(conditionInfo(sheet, ref, t).body).toBe(description);
      expect(conditionInfo(sheet, ref, spanish).body).not.toBe(description);
    }
  });

  it('keeps the text a pack gives its own condition', () => {
    const own = { ref: 'mine/prone', name: 'Prone', description: 'My rule.' };
    expect(conditionInfo(sheetWith({ conditionContent: [own] }), own.ref, t).body).toBe('My rule.');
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
