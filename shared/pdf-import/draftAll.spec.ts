import { describe, expect, it } from 'vitest';

import { draftAll } from './draftAll';
import { textLines } from './modelTables';
import { NO_READINGS, type Readings } from './readings';
import { pagesToAsk } from './readingPlan';
import type { Line, PdfBook, PdfPage, TextRun } from './types';

const run = (text: string, y: number, height = 10): TextRun => ({ text, x: 60, y, height, width: 100 });
const pageOf = (number: number, runs: TextRun[]): PdfPage => ({ number, width: 612, height: 792, runs });
const heading = (text: string, page: number): Line => ({ text, page, indent: true, size: 14 });
const plain = 'the long plain text of this page sets the size and all of its words are known';
const vocabulary = {
  skills: [], items: [], feats: [], spells: [], tools: [],
  knownWords: new Set(`${plain} ability weight gp lb lamp tender tools s wondrous item rare origin feat orc`.split(' ')),
};
const tool = (name: string) => pageOf(3, [run(`${name} (5 GP)`, 700, 14), run('Ability: the text Weight: 5 lb.', 680), run(plain, 660)]);
const magic = (name: string) => pageOf(4, [run(name, 700, 14), run('Wondrous Item, Rare', 680), run(plain, 660)]);
const feat = (name: string) => pageOf(5, [run(name, 700, 14), run('Origin Feat', 680), run(plain, 660)]);
const species = (name: string) => pageOf(6, [run('Species Descriptions', 740, 20), run(name, 700, 14),
  run('Creature Type: the', 680), run('Size: Medium', 660), run('Speed: 30 feet', 640), run(plain, 620)]);
const bookOf = (...pages: PdfPage[]): PdfBook => ({ pages, outline: [], scanned: true });
const book = bookOf(tool("LAMP TEN DER'S TOOLS"), magic('LAMP TEN DFR'), feat('LAMP TEN DER'), species('0RC'));

describe('draftAll', () => {
  it('doubts a garbled name whatever kind it is', () => {
    const { found } = draftAll(book, vocabulary, NO_READINGS);
    for (const [kind, count] of [['items', 2], ['feats', 1], ['species', 1]] as const) {
      expect(found[kind]).toHaveLength(count);
      expect(found[kind].flatMap((one) => one.notes)).toContainEqual(
        expect.objectContaining({ kind: 'misread-name', field: 'name' }));
      expect(found[kind].filter((one) => one.status === 'good')).toEqual([]);
    }
  });

  it('is sure of a scanned entry only once a second reading agrees', () => {
    const scan = bookOf(tool("LAMP TENDER'S TOOLS"));
    const statuses = (readings: Readings) => draftAll(scan, vocabulary, readings).found.items.map((one) => one.status);
    expect(statuses(NO_READINGS)).toEqual(['check']);
    const lines = new Map([[3, textLines(`LAMP TENDER'S TOOLS (5 GP)\nAbility: the text Weight: 5 lb.\n${plain}`, 3)]]);
    expect(statuses({ ...NO_READINGS, lines })).toEqual(['good']);
  });

  it('is sure of a clear entry in a book that is no scan', () => {
    const { found } = draftAll({ ...bookOf(tool("LAMP TENDER'S TOOLS")), scanned: false }, vocabulary, NO_READINGS);
    expect(found.items.map((one) => one.status)).toEqual(['good']);
  });

  it.each(['The Lamp table', 'the Lamp stat block'])('doubts a text that names one: %s', (named) => {
    const page = pageOf(3, [run("LAMP TENDER'S TOOLS (5 GP)", 700, 14), run(`Weight: 5 lb. ${named}`, 680), run(plain, 660)]);
    const { found } = draftAll({ ...bookOf(page), scanned: false }, vocabulary, NO_READINGS);
    expect(found.items[0]!.notes).toEqual([{ kind: 'unread-text', field: 'table' }]);
  });

  it('doubts a text that runs on past the next heading', () => {
    const page = pageOf(3, [run("LAMP TENDER'S TOOLS (5 GP)", 700, 14), run('Weight: 5 lb. OTHER TOOLS', 680), run(plain, 660)]);
    const { found } = draftAll({ ...bookOf(page), scanned: false }, vocabulary, NO_READINGS);
    expect(found.items[0]!.notes).toEqual([{ kind: 'may-hold-another-entry', field: 'description' }]);
  });

  it('asks for the page of each garbled name', () => {
    const asked = pagesToAsk(book, vocabulary).filter((ask) => ask.kind === 'text').map((ask) => ask.page);
    expect(asked).toEqual(expect.arrayContaining([3, 4, 5, 6]));
  });

  it('leaves running text as the script read it', () => {
    const misread = pageOf(3, [run("LAMP TENDER'S TOOLS (5 GP)", 700, 14), run('Abillty: the text Weight: 5 lb.', 680), run(plain, 660)]);
    const lines = new Map([[3, [{ ...heading('Ability: the text Weight: 5 lb.', 3), size: 10 }]]]);
    const { found } = draftAll(bookOf(misread), vocabulary, { ...NO_READINGS, lines });
    expect(found.items[0]!.entry).toMatchObject({ description: expect.stringContaining('Abillty') });
  });

  it('takes the names from the second reading, key and all', () => {
    const lines = new Map([
      [3, [heading("LAMP TENDER'S TOOLS (5 GP)", 3)]],
      [4, [heading('LAMP TENDER', 4)]],
    ]);
    const { found } = draftAll(bookOf(tool("LAMP TEN DER'S TOOLS"), magic('LAMP TEN DFR')), vocabulary, { ...NO_READINGS, lines });
    expect(found.items.map((one) => [one.entry.key, one.status])).toEqual(
      [['lamp-tenders-tools', 'check'], ['lamp-tender', 'check']]);
  });
});
