import { describe, expect, it } from 'vitest';

import { draftClasses } from './draftClasses';
import type { PdfPage, TextRun } from './types';

const run = (text: string, x: number, y: number, height = 10): TextRun =>
  ({ text, x, y, height, width: text.length * 4 });
const levelRow = (level: number): TextRun[] => {
  const y = 420 - level * 15;
  const features: Record<number, string> = { 1: 'Kindle', 2: 'Missing Art', 4: 'Ability Score Improvement' };
  return [run(`${level}`, 80, y, 9.5), run('+2', 129, y, 9.5), run(features[level] ?? '—', 170, y, 9.5),
    run('1', 500, y, 9.5)];
};
const page: PdfPage = {
  number: 9,
  width: 612,
  height: 792,
  runs: [
    run('Core Lamplighter Traits', 63, 720, 10.5),
    run('Hit Point Die D8 per Lamplighter level', 67, 700, 9.5),
    run('Saving Throw Proficiencies Wisdom and Charisma', 67, 686, 9.5),
    run('Skill Proficiencies Choose 1: History', 67, 672, 9.5),
    run('Weapon Proficiencies Simple weapons', 67, 658, 9.5),
    run('Armor Training None', 67, 644, 9.5),
    run('Lamplighter Class Features', 63, 610, 14),
    run('Level 1: Kindle', 63, 580, 12),
    run('Intelligence is your spellcasting ability.', 63, 560),
    run('A second line of plain body text, long enough to set the size.', 63, 548),
    run('Level', 71, 438, 9.5), run('Glow', 498, 438, 9.5),
    ...Array.from({ length: 20 }, (_, i) => levelRow(i + 1)).flat(),
  ],
};

describe('draftClasses', () => {
  const [draft] = draftClasses({ pages: [page], outline: [] }, { skills: ['history'] }).classes;

  it('drafts the class with its traits, features and table', () => {
    expect(draft!.class).toMatchObject({
      key: 'lamplighter', name: 'Lamplighter', hitDie: 8, savingThrows: ['WIS', 'CHA'],
      spellcastingAbility: 'INT', castingProgression: 'none',
      grants: [{ level: 4, kind: 'asi_or_feat', opens: 1 }],
    });
    expect(draft!.class.features).toEqual([{
      key: 'lamplighter-kindle', name: 'Kindle', level: 1,
      description: 'Intelligence is your spellcasting ability. A second line of plain body text, long enough to set the size.',
    }]);
    expect(draft!.columns.map((column) => column.name)).toEqual(['Glow']);
  });

  it('keeps the caption of the level table out of a feature', () => {
    const captioned = { ...page, runs: [...page.runs, run('Lamplighter Features', 63, 536, 10.5)] };
    const [read] = draftClasses({ pages: [captioned], outline: [] }, { skills: [] }).classes;
    expect(read!.class.features![0]!.description).not.toContain('Lamplighter Features');
  });

  it('flags a caster whose casting ability it could not read', () => {
    const slots = [run('1', 440, 438, 9.5),
      ...Array.from({ length: 20 }, (_, i) => run('2', 440, 420 - (i + 1) * 15, 9.5))];
    const runs = [...page.runs.filter((one) => !one.text.includes('spellcasting')), ...slots];
    const [read] = draftClasses({ pages: [{ ...page, runs }], outline: [] }, { skills: [] }).classes;
    expect(read!.class.castingProgression).not.toBe('none');
    expect(read!.notes).toContainEqual({ kind: 'not-found', field: 'spellcastingAbility' });
  });

  it('reads weapon mastery and fighting style picks from features', () => {
    const extra = [
      run('Level 1: Weapon Mastery', 63, 520, 12),
      run('Use the mastery properties of two kinds of weapons.', 63, 505),
      run('Level 2: Fighting Style', 63, 490, 12),
      run('You gain a Fighting Style feat.', 63, 475),
    ];
    const [read] = draftClasses({ pages: [{ ...page, runs: [...page.runs, ...extra] }], outline: [] }, { skills: [] })
      .classes;
    expect(read!.class.grants).toEqual([
      { level: 1, kind: 'weapon_mastery', opens: 2 },
      { level: 2, kind: 'fighting_style', opens: 1 },
      { level: 4, kind: 'asi_or_feat', opens: 1 },
    ]);
  });

  it('takes the model\'s reading of a page over its own, and says so', () => {
    const seen = ['Hit Point Die D10 per Lamplighter level', 'Saving Throw Proficiencies Wisdom and Charisma'];
    const traits = new Map([[9, seen.map((text) => ({ text, page: 9, indent: false, size: 0 }))]]);
    const [read] = draftClasses({ pages: [page], outline: [] }, { skills: ['history'] },
      { tables: new Map(), traits, itemRows: new Map(), entries: new Map(), lines: new Map() }).classes;
    expect(read!.class).toMatchObject({ hitDie: 10, savingThrows: ['WIS', 'CHA'], armourTypes: [] });
    expect(read!.notes).toContainEqual({ kind: 'readers-differ', field: 'hitDie', detail: '8' });
  });

  it('keeps a sentence that opens a line with its chapter', () => {
    const more = { ...page, runs: [...page.runs, run('chapter 5) or another feat.', 63, 536)] };
    expect(draftClasses({ pages: [more], outline: [] }, { skills: [] }).classes[0]!.class.features![0]!.description)
      .toContain('chapter 5) or another feat.');
  });

  it('grants the spells of a subclass\'s table, and writes them out', () => {
    const subclass = [
      run('Lamplighter Subclass: Dusk', 63, 520, 14), run('Level 3: Dusk Spells', 63, 505, 12), run('You have these ready.', 63, 490),
      run('Dusk Spells', 63, 478, 10.5), run('Lamplighter Level Prepared Spells', 63, 466), run('3 Dim, Snuff', 63, 454),
    ];
    const spells = [{ name: 'Dim', ref: 'dim' }, { name: 'Snuff', ref: 'srd-5.2.1/snuff' }];
    const [read] = draftClasses({ pages: [{ ...page, runs: [...page.runs.filter((one) => one.y > 540), ...subclass] }], outline: [] },
      { skills: [], spells }).classes;
    expect(read!.class.subclasses![0]!.features![0]).toMatchObject({
      description: 'You have these ready.\n\nDusk Spells\nLevel 3: Dim, Snuff',
      grantedSpells: [{ spell: 'dim', grantLevel: 3, replaceable: false }, { spell: 'srd-5.2.1/snuff', grantLevel: 3, replaceable: false }],
    });
  });

  it('flags a feature whose table of spells it did not find', () => {
    const runs = [...page.runs, run('You always have the listed spells prepared.', 63, 536)];
    expect(draftClasses({ pages: [{ ...page, runs }], outline: [] }, { skills: [] }).classes[0]!.notes)
      .toContainEqual({ kind: 'unread-text', field: 'features', detail: 'Kindle' });
  });

  describe('in a scan', () => {
    const words = 'intelligence is your spellcasting ability a second line of plain body text long enough to set the size';
    const twice = (text: string) => draftClasses({ pages: [page], outline: [] }, { skills: [] }, undefined, [], {
      lines: ['CORE LAMPLIGHTER TRAITS', 'LAMPLIGHTER CLASS FEATURES', 'LEVEL 1: KINDLE', text]
        .map((one) => ({ text: one, page: 9, indent: true, size: 10 })),
      rules: { scanned: true, knownWords: new Set(words.split(' ')) },
    }).classes[0]!;
    const plain = page.runs.slice(8, 10).map((one) => one.text).join(' ');

    it('trusts a feature two readings agree on', () => {
      expect(twice(plain).notes.filter((note) => note.field === 'features' && note.kind !== 'table-feature-missing')).toEqual([]);
    });

    it('flags one they part on, by name', () => {
      expect(twice(plain.replace('second', 'plain')).notes)
        .toContainEqual({ kind: 'feature-differs', field: 'features', detail: 'Kindle: "second" / "plain"' });
    });
  });

  it('marks a feature the table names and the text does not have', () => {
    expect(draft!.notes).toContainEqual({ kind: 'table-feature-missing', field: 'features', detail: 'Missing Art' });
    expect(draft!.status).toBe('check');
  });
});
