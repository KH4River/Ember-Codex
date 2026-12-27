import { describe, expect, it } from 'vitest';

import { pagesToAsk, toReadings } from './readingPlan';
import type { PdfPage, TextRun } from './types';

const run = (text: string, y: number, height = 10): TextRun => ({ text, x: 60, y, height, width: 100 });
const pageOf = (number: number, texts: TextRun[]): PdfPage => ({ number, width: 612, height: 792, runs: texts });
const weapons = pageOf(2, Array.from({ length: 6 }, (_, i) => run(`Stick ${i} 1d4 Slashing`, 700 - i * 14)));
const traits = pageOf(5, [run('Core Lamplighter Traits', 720), run('Hit Point Die D8 per level', 700),
  run('Lamplighter Class Features', 600, 14), run('Level 1: Kindle', 580, 12), run('You light lamps.', 560)]);

describe('pagesToAsk', () => {
  const asks = pagesToAsk({ pages: [weapons, traits], outline: [] }, { skills: [], items: [], feats: [], spells: [], tools: [], knownWords: new Set() });

  it('asks for each class\'s traits and level table, doubtful where the script flags them', () => {
    expect(asks).toContainEqual({ page: 5, kind: 'traits', doubtful: true });
    expect(asks).toContainEqual({ page: 6, kind: 'table', doubtful: true });
  });

  it('asks for the pages of the features, which only a scan needs read twice', () => {
    const features = pageOf(8, [run('Level 2: Wick', 700, 12), run('You trim wicks.', 680)]);
    const read = pagesToAsk({ pages: [traits, features], outline: [] },
      { skills: [], items: [], feats: [], spells: [], tools: [], knownWords: new Set('kindle wick lamplighter'.split(' ')) });
    expect(read.filter((ask) => ask.kind === 'text')).toEqual([
      { page: 6, kind: 'text', doubtful: false }, { page: 8, kind: 'text', doubtful: false }, { page: 9, kind: 'text', doubtful: false },
    ]);
  });

  it('asks for the pages of weapons and armour', () => {
    expect(asks).toContainEqual({ page: 2, kind: 'items', doubtful: true });
  });
});

describe('toReadings', () => {
  it('sorts each answer by what was asked of the page', () => {
    const read = toReadings([
      { page: 2, kind: 'items', text: '<table><tr><td>Club</td><td>2 lb.</td></tr></table>' },
      { page: 5, kind: 'traits', text: 'Hit Point Die D8' },
      { page: 6, kind: 'table', text: 'no table here' },
    ]);
    expect(read.itemRows.get(2)).toEqual(['Club 2 lb.']);
    expect(read.traits.get(5)!.map((line) => line.text)).toEqual(['Hit Point Die D8']);
    expect(read.tables.size).toBe(0);
  });
});

describe('the pages of spells', () => {
  const spell = (header: string) => pageOf(7, ['EMBER', header, 'Casting Time: Action', 'Range: 60 feet',
    'Components: V, S', 'Duration: Instantaneous', 'A dim ember.'].map((text, i) => run(text, 700 - i * 14)));
  const asked = (header: string, knownWords: string[]) => pagesToAsk({ pages: [spell(header)], outline: [] },
    { skills: [], items: [], feats: [], spells: [], tools: [], knownWords: new Set(knownWords) }).filter((ask) => ask.kind === 'text').map((ask) => ask.page);

  it('are asked for where a second reading could settle a doubt', () => {
    expect(asked('Level 1 Evocation (Wizard)', [])).toEqual([7, 8]);
  });

  it('are left where it could not', () => {
    expect(asked('Level 1 Evocation (Glass) (Wizard)', ['a', 'dim', 'ember'])).toEqual([]);
  });
});
