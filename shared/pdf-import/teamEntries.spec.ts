import { describe, expect, it } from 'vitest';

import { teamEntries } from './teamEntries';
import type { DraftEntry, DraftNote } from './types';

interface Lamp { glow?: number; description?: string }
const words = new Set(['you', 'light', 'a', 'lamp']);
const lamp = (name: string, more: Lamp, notes: DraftNote[] = []): DraftEntry<Lamp> => ({
  entry: { key: name.toLowerCase(), name, ...more }, page: 3, notes,
  status: notes.length === 0 ? 'good' : notes.some((note) => note.kind === 'not-found') ? 'missing' : 'check',
});

describe('teamEntries', () => {
  it('leaves an entry the script is sure of', () => {
    const script = [lamp('Wick', { glow: 1 })];
    expect(teamEntries(script, [lamp('Wick', { glow: 9 })], { knownWords: words, scanned: false })).toEqual(script);
  });

  it('fills what the script missed, to be checked', () => {
    const [read] = teamEntries([lamp('Wick', {}, [{ kind: 'not-found', field: 'glow' }])],
      [lamp('Wick', { glow: 2 })], { knownWords: words, scanned: false });
    expect(read).toMatchObject({ status: 'check', entry: { glow: 2 }, notes: [{ kind: 'model-filled', field: 'glow' }] });
  });

  it('keeps whichever description has fewer words no book has', () => {
    const doubt: DraftNote[] = [{ kind: 'unknown-words', field: 'description' }];
    const [bad] = teamEntries([lamp('Wick', { description: 'Yqu hght a larnp' }, doubt)],
      [lamp('Wick', { description: 'You light a lamp' })], { knownWords: words, scanned: false });
    expect(bad!.entry.description).toBe('You light a lamp');
    const [fine] = teamEntries([lamp('Wick', { description: 'You light a lamp' }, doubt)],
      [lamp('Wick', { description: 'Yqu hght a larnp' })], { knownWords: words, scanned: false });
    expect(fine).toMatchObject({ status: 'check', entry: { description: 'You light a lamp' }, notes: expect.arrayContaining(doubt) });
  });

  it('matches a name the script misread on the same page', () => {
    const read = teamEntries([lamp('Wlck', {}, [{ kind: 'misread-name', field: 'name' }])],
      [lamp('Wick', {})], { knownWords: words, scanned: false });
    expect(read.map((one) => one.entry.name)).toEqual(['Wick']);
  });

  it('keeps a name the script did not doubt', () => {
    const [read] = teamEntries([lamp('Wick', {}, [{ kind: 'not-found', field: 'glow' }])],
      [lamp('Wigk', { glow: 2 })], { knownWords: words, scanned: false });
    expect(read!.entry).toEqual({ key: 'wick', name: 'Wick', glow: 2 });
  });

  describe('in a scan', () => {
    const scan = { knownWords: words, scanned: true };
    const read = (script: Lamp, model: Lamp) => teamEntries([lamp('Wick', script)], [lamp('Wick', model)], scan)[0]!;

    it('is sure of what two readings agree on, in the cleaner text', () => {
      expect(read({ glow: 1, description: 'You liqht a lamp' }, { glow: 1, description: 'You light a lamp' }))
        .toMatchObject({ status: 'good', entry: { glow: 1, description: 'You light a lamp' } });
    });

    it('doubts what they differ on, or only one of them has', () => {
      expect(read({ glow: 1 }, { glow: 2 }).status).toBe('check');
      expect(read({ glow: 1 }, {}).status).toBe('check');
      expect(read({}, { glow: 1 }).status).toBe('check');
      expect(read({ description: 'You light a lamp' }, { description: 'You light' }).status).toBe('check');
    });

    it('doubts what only one reading holds', () => {
      const [once] = teamEntries([lamp('Wick', { glow: 1 })], [], scan);
      expect(once).toMatchObject({ status: 'check', notes: [{ kind: 'read-once' }] });
    });

    it('keeps the doubts of either reading', () => {
      const doubt: DraftNote[] = [{ kind: 'unmapped-mechanic', field: 'heal' }];
      expect(teamEntries([lamp('Wick', {})], [lamp('Wick', {}, doubt)], scan)[0]!.notes).toEqual(doubt);
    });
  });

  it('adds an entry only the model found, to be checked', () => {
    const [, added] = teamEntries([lamp('Wick', {})], [lamp('Lantern', {})], { knownWords: words, scanned: false });
    expect(added).toMatchObject({ status: 'check', notes: [{ kind: 'model-filled', field: 'entry' }] });
  });
});
