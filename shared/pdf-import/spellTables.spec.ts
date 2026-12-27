import { describe, expect, it } from 'vitest';

import { textLines } from './modelTables';
import { spellTables } from './spellTables';
import type { Line } from './types';

const SPELLS = ['Dim', 'Dim of Dusk', 'Wall of Lamps', 'Lamp Oil', 'Snuff', 'Ray of Soot'];
const lines = (...texts: string[]): Line[] => texts.map((text) => ({ text, page: 4, indent: false, size: 10 }));
const intro = 'You always have the listed spells ready.';

describe('spellTables', () => {
  it('reads the levels and spells, and leaves the text around them', () => {
    const { text, tables } = spellTables(lines(
      intro, 'LAMP SPELLS', 'Tender Level Prepared Spells', '3 Dim, Wall of', 'Lamps', '5 Snuff', 'In addition, you glow.',
    ), SPELLS);
    expect(text.map((line) => line.text)).toEqual([intro, 'In addition, you glow.']);
    expect(tables).toEqual([{ name: 'LAMP SPELLS', rows: [
      { level: 3, spells: ['Dim', 'Wall of Lamps'] }, { level: 5, spells: ['Snuff'] },
    ], unknown: [] }]);
  });

  it.each([[['Tender Prepared Spells', 'Level']], [['Tender', 'Level Spells']]])('reads a header on two lines: %s', (header) => {
    const { tables, text } = spellTables(lines(intro, 'LAMP SPELLS', ...header, '3 Dim'), SPELLS);
    expect(tables[0]!.rows).toEqual([{ level: 3, spells: ['Dim'] }]);
    expect(text).toHaveLength(1);
  });

  it('reads through what a scan garbles', () => {
    const { tables } = spellTables(lines(
      'LAMP SPELLS', 'Tender level Spells', '3 Wall ofLarnps, Ray ofSoot', '.:. 9 Lamp Oil, Snu-', 'ff',
    ), SPELLS);
    expect(tables[0]!.rows).toEqual([
      { level: 3, spells: ['Wall of Lamps', 'Ray of Soot'] }, { level: 9, spells: ['Lamp Oil', 'Snuff'] },
    ]);
  });

  it.each([['3 Dim', 'of Dusk, Snuff'], ['3 Snuff, Dim of', 'Dusk']])('goes on where a shorter name is a spell too: %s', (row, more) => {
    const { tables, text } = spellTables(lines('LAMP SPELLS', 'Tender Level Spells', row, more, '5 Snuff'), SPELLS);
    expect(tables[0]!.rows[0]!.spells).toContain('Dim of Dusk');
    expect(tables[0]!.rows).toHaveLength(2);
    expect(text).toEqual([]);
  });

  it('says which spells it does not know', () => {
    const { tables } = spellTables(lines('LAMP SPELLS', 'Tender Level Spells', '3 Dim, Conjure Moth'), SPELLS);
    expect(tables[0]).toMatchObject({ rows: [{ level: 3, spells: ['Dim'] }], unknown: ['Conjure Moth'] });
  });

  it.each([
    ['columns set with bars', 'LAMP SPELLS\n\n| Tender Level | Spells |\n| :--- | :--- |\n| 3 | Dim, Snuff |\n| 5 | Lamp Oil |'],
    ['a table of cells', 'LAMP SPELLS\n<table><tr><th>Tender Level</th><th>Spells</th></tr><tr><td>3</td><td>Dim, Snuff</td></tr><tr><td>5</td><td>Lamp Oil</td></tr></table>'],
    ['spaces for columns', '**LAMP SPELLS**\n**Tender Level** & **Spells**\n3 &nbsp;&nbsp;*Dim*, *Snuff*\n5 &nbsp;&nbsp;*Lamp Oil*'],
  ])('reads what the model writes as %s', (_, written) => {
    expect(spellTables(textLines(written, 4), SPELLS).tables).toEqual([{ name: 'LAMP SPELLS', rows: [
      { level: 3, spells: ['Dim', 'Snuff'] }, { level: 5, spells: ['Lamp Oil'] },
    ], unknown: [] }]);
  });

  it('reads several tables of one feature', () => {
    const { tables } = spellTables(lines(
      'DRY LAND', 'Tender Level Circle Spells', '3 Dim', 'WET LAND', 'Tender Level Circle Spells', '3 Snuff',
    ), SPELLS);
    expect(tables.map((table) => table.name)).toEqual(['DRY LAND', 'WET LAND']);
  });
});
