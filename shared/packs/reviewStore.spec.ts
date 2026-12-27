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
