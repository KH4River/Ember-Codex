import { describe, expect, it } from 'vitest';

import { levelTable, textLines, tableRowsOf, traitLines } from './modelTables';

const row = (cells: string[]) => `<tr>${cells.map((cell) => `<td>${cell}</td>`).join('')}</tr>`;
const header = '<tr><th rowspan="2">Level</th><th colspan="3">Proficiency</th><th rowspan="2">Flames</th>'
  + '<th colspan="2">Spell Slots per Spell Level</th></tr>'
  + '<tr><th>Bonus</th><th>Class Features</th><th></th><th>1</th><th>2</th></tr>';
/** The model leaves a blank cell past the last column. */
const levels = Array.from({ length: 20 }, (_, i) => row([`${i + 1}`, '+2', 'Spark, Glow', '3', '2', '—', '']));
const html = `<table><thead>${header}</thead><tbody>${levels.join('')}</tbody></table>`;

describe('levelTable', () => {
  const table = levelTable(html)!;

  it('names the value columns from the left, past a group heading', () => {
    expect(table.columns.map((column) => column.name)).toEqual(['Flames', '1', '2']);
  });

  it('keeps a column its group heading was too narrow for', () => {
    const narrow = levelTable(html.replace('<th>2</th></tr></thead>', '<th>2</th><th>3</th></tr></thead>'))!;
    expect(narrow.columns.map((column) => column.name)).toEqual(['Flames', '1', '2', '3']);
  });

  it('gives each column a value for each level', () => {
    expect(table.columns.map((column) => column.values[19])).toEqual(['3', '2', '—']);
    expect(table.features[0]).toBe('Spark, Glow');
  });

  it('reads nothing from a table without its twenty levels', () => {
    expect(levelTable(`<table>${header}${levels.slice(1).join('')}</table>`)).toBeNull();
  });
});

describe('tableRowsOf', () => {
  it('joins the cells of each row', () => {
    expect(tableRowsOf(`<table>${row(['<strong>Simple Melee Weapons</strong>'])}${row(['Club', '2 lb.'])}</table>`))
      .toEqual(['Simple Melee Weapons', 'Club 2 lb.']);
  });
});

describe('traitLines', () => {
  it('keeps the block of the traits table and leaves the prose after it', () => {
    const text = 'CORE EMBER TRAITS\n\nPrimary Ability Wisdom\nHit Point Die D8 per level\n\nEmbers glow.';
    expect(traitLines(text, 4).map((line) => line.text))
      .toEqual(['Primary Ability Wisdom', 'Hit Point Die D8 per level']);
  });
});

describe('textLines', () => {
  it('drops the marks of bold text', () => {
    expect(textLines('**Range:** 90 feet', 2).map((line) => line.text)).toEqual(['Range: 90 feet']);
  });
});
