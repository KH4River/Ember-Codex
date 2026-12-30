import { describe, expect, it } from 'vitest';

import { findSpells } from './spellEntries';
import type { Line } from './types';

const lines = (page: number, ...texts: string[]): Line[] =>
  texts.map((text) => ({ text, page, indent: false, size: 10 }));
const lance = lines(1, 'EMBER LANCE', 'Level 3 Evocation (Sorcerer, Wizard)', 'Casting Time: Action', 'A lance of embers.');
const spark = lines(1, 'SPARK OF DUSK', 'Evocation Cantrip (Wizard)', 'Casting Time: Action', 'A dim spark.');

describe('findSpells', () => {
  it('splits a cantrip from the spell before it', () => {
    const { blocks } = findSpells([...lance, ...spark], []);
    expect(blocks.map((b) => [b.name, b.header.level, b.body.length]))
      .toEqual([['Ember Lance', 3, 2], ['Spark of Dusk', 0, 2]]);
    expect(blocks[0]?.header).toMatchObject({ school: 'evocation', classes: ['Sorcerer', 'Wizard'], older: false });
  });

  it('reads the older header and a wrapped class list', () => {
    const old = lines(1, 'ASH VEIL', '2nd-level illusion (ritual)', 'Casting Time: 1 action');
    const wrapped = lines(1, 'CINDER OATH', 'Level 1 Abjuration (Cleric, Druid,', 'Paladin)', 'Casting Time: Action');
    const { blocks } = findSpells([...old, ...wrapped], []);
    expect(blocks[0]?.header).toMatchObject({ level: 2, ritual: true, older: true, classes: [] });
    expect(blocks[1]?.header.classes).toEqual(['Cleric', 'Druid', 'Paladin']);
  });

  it('reads an older cantrip, whose bracket is not a class list', () => {
    const old = lines(1, 'ASH WINK', 'Illusion cantrip (ritual)', 'Casting Time: 1 action');
    expect(findSpells(old, []).blocks[0]?.header)
      .toEqual({ level: 0, school: 'illusion', classes: [], ritual: true, older: true });
  });

  it('reads a header whose spaces the scan lost or added', () => {
    const squeezed = lines(1, 'ASH WINK', 'Level3Evoca tion (Bard, Wizard)');
    const cantrip = lines(1, 'ASH VEIL', 'IllusionCantrip(Wizard)');
    expect(findSpells([...squeezed, ...cantrip], []).blocks.map((b) => [b.header.level, b.header.school, b.header.classes]))
      .toEqual([[3, 'evocation', ['Bard', 'Wizard']], [0, 'illusion', ['Wizard']]]);
    expect(findSpells(lines(1, 'ASH VEIL', 'Level 3 Evocatlon (Bard)'), []).blocks).toEqual([]);
  });

  it.each([
    ['Level 3 Necrnmancy (Cleric, Wizard)', 3, 'necromancy'],
    ['• Level 2 TI-ansmutation (Druid)', 2, 'transmutation'],
    ['Level I Abjuration (Warlock)', 1, 'abjuration'],
    ['Cantrip Evocation (Sorcerer)', 0, 'evocation'],
  ])('splits at a header the scan garbled: %s', (written, level, school) => {
    const next = lines(1, 'DUSK CALL', written, 'Casting Time: Action', 'A call.');
    const { blocks } = findSpells([...lance, ...next], []);
    expect(blocks.map((b) => [b.name, b.body.length])).toEqual([['Ember Lance', 2], ['Dusk Call', 2]]);
    expect(blocks[1]?.header).toMatchObject({ level, school });
    expect(blocks[1]?.notes.map((note) => note.kind)).toContain('ocr-corrected');
  });

  it('doubts a level the scan turned into another letter', () => {
    const next = lines(1, 'DUSK CALL', 'LevelJ Divination (Bard)', 'Casting Time: Action');
    expect(findSpells([...lance, ...next], []).blocks[1]?.notes)
      .toContainEqual({ kind: 'unexpected-value', field: 'spellLevel' });
  });

  it('joins a name set over two lines', () => {
    const long = lines(1, 'THE LANTERN OF', 'QUIET HOURS', 'Level 2 Divination (Bard)');
    expect(findSpells(long, []).blocks[0]?.name).toBe('The Lantern of Quiet Hours');
  });

  it('takes the outline spelling only for the same letters', () => {
    const outline = [{ title: 'Ember lance (R)', page: 1, depth: 3 }];
    expect(findSpells(lance, outline).blocks[0]?.name).toBe('Ember lance');
    const near = findSpells(lance, [{ title: 'Ember Dance', page: 1, depth: 3 }]).blocks[0];
    expect(near?.name).toBe('Ember Lance');
    expect(near?.notes).toEqual([{ kind: 'name-differs-from-outline', field: 'name', detail: 'Ember Dance' }]);
  });

  it('lists a bookmarked spell it could not find', () => {
    const outline = [
      { title: 'Ember Lance', page: 1, depth: 3 },
      { title: 'Lost Hymn', page: 1, depth: 3 },
      { title: 'Appendix', page: 9, depth: 0 },
    ];
    expect(findSpells(lance, outline).missed.map((m) => m.title)).toEqual(['Lost Hymn']);
  });

  it('stops the last spell before the appendices', () => {
    const tail = [...lines(2, 'still the spell'), ...lines(3, 'Appendix A')];
    const block = findSpells([...lance, ...tail], []).blocks[0];
    expect(block?.body.at(-1)?.text).toBe('still the spell');
    expect(block?.notes.map((n) => n.kind)).toContain('cut-short');
  });

  it('reads a header with a tag before its class list', () => {
    const tagged = lines(1, 'ASH VEIL', 'Level 2 Necromancy (Cinder Rite) (Druid,', 'Bard)');
    const [block] = findSpells(tagged, []).blocks;
    expect(block?.header.classes).toEqual(['Druid', 'Bard']);
    expect(block?.notes).toEqual([{ kind: 'unread-text', field: 'school', detail: 'Cinder Rite' }]);
  });

  it('leaves a heading above the name out when the outline says so', () => {
    const headed = lines(1, 'SPELLS BY NAME', 'ASH VEIL', 'Level 2 Illusion (Bard)');
    const outline = [{ title: 'Ash Veil', page: 1, depth: 3 }];
    expect(findSpells(headed, outline).blocks[0]?.name).toBe('Ash Veil');
  });
});

describe('a bracket that never closes', () => {
  it('is not followed past the lines a class list wraps over', () => {
    const texts = ['EMBER', 'Level 1 Evocation (Wizard', 'one', 'two', 'three', 'four', 'five)'];
    const lines = texts.map((text) => ({ text, page: 1, indent: false, size: 10 }));
    expect(findSpells(lines, []).blocks).toEqual([]);
  });
});
