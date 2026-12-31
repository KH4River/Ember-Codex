import { describe, expect, it, vi } from 'vitest';

import { packFile, type ReviewDraft, type ReviewEntry } from './review';
import { createReviewStore, rowsOf } from './reviewStore';

const entry = (id: string, more: Partial<ReviewEntry> = {}): ReviewEntry => ({
  id, kind: 'spells', entry: { key: id, name: id }, page: 1, status: 'check',
  notes: [{ kind: 'readers-differ', field: 'spellRange', detail: '"Self"' }], ...more,
});
const source = { key: 'book', name: 'Book', version: '1', license: null, attribution: null };
const draft: ReviewDraft = {
  name: 'Book',
  source,
  entries: [
    entry('ember', { page: 4 }), entry('ash', { page: 2 }),
    entry('wick', { status: 'good', notes: [] }),
    entry('gone', { status: 'missing', notes: [{ kind: 'not-found', field: 'entry' }] }),
    entry('tough', { kind: 'feats', status: 'good', notes: [] }),
  ],
};
function opened() {
  const save = vi.fn();
  const store = createReviewStore(save);
  store.open(structuredClone(draft));
  return { store, save };
}
const selected = (store: ReturnType<typeof createReviewStore>) =>
  store.state().draft!.entries.find((one) => one.id === store.state().selected)!;

describe('createReviewStore', () => {
  it('opens on what needs checking, in page order', () => {
    const { store } = opened();
    expect(store.state()).toMatchObject({ kind: 'spells', filter: 'check', selected: 'ash' });
    expect(rowsOf(store.state()).map((one) => one.id)).toEqual(['ash', 'ember']);
  });

  it('clears a field\'s notes when the player writes it, and saves', () => {
    const { store, save } = opened();
    store.setValue('spellRange', '30 feet');
    expect(selected(store)).toMatchObject({ status: 'good', notes: [], edited: true, entry: { spellRange: '30 feet' } });
    expect(save).toHaveBeenCalledWith(store.state().draft);
  });

  it('takes the other reading of a field', () => {
    const { store } = opened();
    store.useOther(0);
    expect(selected(store)).toMatchObject({ status: 'good', entry: { spellRange: 'Self' } });
  });

  it('keeps the doubts about other features when one is written', () => {
    const notes = [
      { kind: 'feature-differs' as const, field: 'features', detail: 'Glow: "hour" / "minute"' },
      { kind: 'read-once' as const, field: 'features', detail: 'Dim' },
    ];
    const store = createReviewStore(vi.fn());
    store.open({ ...draft, entries: [entry('tender', { kind: 'classes', notes })] });
    store.setValue('features', []);
    expect(selected(store)).toMatchObject({ status: 'check', notes });
    store.clearNote(0);
    store.clearNote(0);
    expect(selected(store).status).toBe('good');
  });

  it('leaves out a granted spell the pack does not hold', () => {
    const grants = (...spells: string[]) => spells.map((spell) => ({ spell, grantLevel: 3, replaceable: false }));
    const tender = entry('tender', { kind: 'classes', entry: { key: 'tender', name: 'Tender', subclasses: [
      { key: 'dusk', name: 'Dusk', unlockLevel: 3, features: [
        { key: 'dusk-spells', name: 'Dusk Spells', level: 3, description: '', grantedSpells: grants('ember', 'gone', 'srd-5.2.1/light') }] }] } });
    const file = packFile(source, [...draft.entries, tender]);
    expect(file.classes![0]!.subclasses![0]!.features![0]!.grantedSpells).toEqual(grants('ember', 'srd-5.2.1/light'));
  });

  it('writes a field inside another, and drops one emptied', () => {
    const { store } = opened();
    store.setValue('weapon.damageDice', '1d4');
    expect(selected(store).entry['weapon']).toEqual({ damageDice: '1d4' });
    store.setValue('weapon.damageDice', undefined);
    expect(selected(store).entry['weapon']).toEqual({});
  });

  it('marks an entry good and moves to the next row', () => {
    const { store } = opened();
    store.markGood();
    expect(store.state().selected).toBe('ember');
    expect(rowsOf(store.state()).map((one) => one.id)).toEqual(['ember']);
  });

  it('keeps a left-out entry in the list and out of the pack', () => {
    const { store } = opened();
    store.toggleLeftOut();
    expect(rowsOf(store.state()).map((one) => one.id)).toContain('ash');
    expect(packFile(source, store.state().draft!.entries).spells!.map((spell) => spell.key))
      .toEqual(['ember', 'wick']);
  });

  it('puts what was read from a box into a missing entry, or adds it', () => {
    const { store } = opened();
    store.setFilter('missing');
    store.take(entry('new', { entry: { key: 'gone-read', name: 'Gone' }, page: 3 }));
    expect(selected(store)).toMatchObject({ id: 'gone', entry: { key: 'gone-read' }, status: 'check' });
    store.take(entry('new'));
    expect(store.state().selected).toBe('new');
  });
});

describe('proposals', () => {
  const doubt = (sentence: string, proposal?: object) =>
    ({ kind: 'unmapped-mechanic' as const, field: 'description', detail: sentence, sentence, ...(proposal && { proposal }) });
  const speed = { effect: { speeds: [{ kind: 'walk' as const, speedDelta: 5 }] } };
  const feat = (id: string, notes: object[]) =>
    ({ id, kind: 'feats' as const, page: 1, status: 'check' as const, notes, entry: { key: id, name: id } });
  const opened = () => {
    const store = createReviewStore(() => undefined);
    store.open({
      name: 'B', source: { key: 'b', name: 'B', version: '1', license: null, attribution: null },
      entries: [feat('a', [doubt('x', speed)]), feat('b', [doubt('y')])] as never,
    });
    return store;
  };

  it('keeps those only to be confirmed apart from those to check', () => {
    const store = opened();
    expect(rowsOf(store.state()).map((one) => one.id)).toEqual(['b']);
    store.setFilter('confirm');
    expect(rowsOf(store.state()).map((one) => one.id)).toEqual(['a']);
  });

  it('accepts one, and a rejected one leaves its doubt to check', () => {
    const store = opened();
    store.setFilter('confirm');
    store.accept(0);
    expect(store.state().draft!.entries[0]!.status).toBe('good');
    const again = opened();
    again.setFilter('confirm');
    again.reject(0);
    expect(again.state().draft!.entries[0]!.notes).toEqual([doubt('x')]);
    again.setFilter('check');
    expect(rowsOf(again.state()).map((one) => one.id)).toEqual(['a', 'b']);
  });

  it('opens on those to confirm where nothing is to check', () => {
    const store = createReviewStore(() => undefined);
    store.open({
      name: 'B', source: { key: 'b', name: 'B', version: '1', license: null, attribution: null },
      entries: [feat('a', [doubt('x', speed)])] as never,
    });
    expect(store.state().filter).toBe('confirm');
  });
});

describe('accept all', () => {
  const speed = { effect: { speeds: [{ kind: 'walk' as const, speedDelta: 5 }] } };
  const doubt = (sentence: string, proposal?: object) =>
    ({ kind: 'unmapped-mechanic' as const, field: 'description', detail: sentence, sentence, ...(proposal && { proposal }) });

  it('takes every proposal of the entry at once, and leaves a doubt without one', () => {
    const store = createReviewStore(() => undefined);
    store.open({
      name: 'B', source: { key: 'b', name: 'B', version: '1', license: null, attribution: null },
      entries: [{
        id: 'feats:0', kind: 'feats', page: 1, status: 'check', entry: { key: 'a', name: 'A' },
        notes: [doubt('x', speed), doubt('y'), doubt('z', {})],
      }],
    });
    store.acceptAll();
    const [done] = store.state().draft!.entries;
    expect(done!.notes).toEqual([doubt('y')]);
    expect((done!.entry as unknown as { effects: unknown[] }).effects).toHaveLength(1);
  });
});
