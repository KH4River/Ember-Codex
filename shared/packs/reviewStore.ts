import { grade } from '../pdf-import/grade';
import { accepted } from '../pdf-import/proposals';
import { rejudged } from '../pdf-import/rejudge';
import type { EntryStatus } from '../pdf-import/types';
import { groupOf, REVIEW_KINDS, type ReviewDraft, type ReviewEntry, type ReviewKind } from './review';

/** Notes on one of many parts, which a change to another part leaves open. */
const PARTS = new Set(['features', 'subclasses']);

export type ReviewFilter = EntryStatus | 'confirm' | 'all';

export interface ReviewState {
  draft: ReviewDraft | null;
  kind: ReviewKind;
  filter: ReviewFilter;
  search: string;
  selected: string | null;
}

export type ReviewStore = ReturnType<typeof createReviewStore>;

/** The entries the list shows, in the book's order. */
export function rowsOf({ draft, kind, filter, search }: ReviewState): ReviewEntry[] {
  const wanted = search.trim().toLowerCase();
  return (draft?.entries ?? [])
    .filter((one) => one.kind === kind && (filter === 'all' || groupOf(one) === filter))
    .filter((one) => one.entry.name.toLowerCase().includes(wanted))
    .sort((a, b) => a.page - b.page);
}

/** What the review screen holds and does. `save` is told of every change. */
export function createReviewStore(save: (draft: ReviewDraft) => void) {
  let state: ReviewState = { draft: null, kind: 'classes', filter: 'check', search: '', selected: null };
  const listeners = new Set<() => void>();

  function set(change: Partial<ReviewState>): void {
    state = { ...state, ...change };
    listeners.forEach((listener) => listener());
  }

  /** Keeps the selection where the list still shows it. */
  function show(change: Partial<ReviewState>): void {
    set(change);
    const rows = rowsOf(state);
    if (!rows.some((one) => one.id === state.selected)) {
      set({ selected: rows[0]?.id ?? null });
    }
  }

  function selected(): ReviewEntry | undefined {
    return state.draft?.entries.find((one) => one.id === state.selected);
  }

  function replace(changed: ReviewEntry): void {
    const draft = state.draft!;
    const entries = draft.entries.map((one) => {
      if (one.id === changed.id) {
        return changed;
      }
      return one;
    });
    set({ draft: { ...draft, entries } });
    save(state.draft!);
  }

  function withNotes(one: ReviewEntry, notes: ReviewEntry['notes']): ReviewEntry {
    return { ...one, notes, status: grade(notes) };
  }

  function setValue(path: string, value: unknown): void {
    const one = selected();
    if (!one) return;
    const [field] = path.split('.') as [string];
    const open = one.notes.filter((note) => note.field !== field || PARTS.has(field));
    replace(rejudged({ ...withNotes(one, open), entry: written(one.entry, path, value), edited: true }, field));
  }

  function move(step: number): void {
    const rows = rowsOf(state);
    const at = rows.findIndex((one) => one.id === state.selected);
    const next = rows[Math.min(rows.length - 1, Math.max(0, at + step))];
    if (next) {
      set({ selected: next.id });
    }
  }

  function clearNote(index: number): void {
    const one = selected();
    if (!one) return;
    replace(withNotes(one, one.notes.filter((_, i) => i !== index)));
  }

  return {
    state: () => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Starts on the first kind with something to check. */
    open(draft: ReviewDraft): void {
      const held = REVIEW_KINDS.filter((kind) => draft.entries.some((one) => one.kind === kind));
      const holds = (group: ReviewFilter) => (kind: ReviewKind) =>
        draft.entries.some((one) => one.kind === kind && groupOf(one) === group);
      set({ draft, selected: null });
      const doubted = held.find(holds('check'));
      if (doubted) {
        show({ kind: doubted, filter: 'check' });
        return;
      }
      const offered = held.find(holds('confirm'));
      if (offered) {
        show({ kind: offered, filter: 'confirm' });
        return;
      }
      show({ kind: held[0] ?? 'classes', filter: 'check' });
    },
    select: (id: string) => set({ selected: id }),
    setKind: (kind: ReviewKind) => show({ kind, search: '' }),
    setFilter: (filter: ReviewFilter) => show({ filter }),
    setSearch: (search: string) => show({ search }),
    move,
    setValue,
    clearNote,
    accept(index: number): void {
      const one = selected();
      const made = one && accepted(one, index);
      if (made) {
        replace(made);
      }
    },
    /** One that cannot be accepted keeps its doubt. */
    acceptAll(): void {
      const one = selected();
      if (!one) return;
      let made = one;
      for (const note of one.notes) {
        made = accepted(made, made.notes.indexOf(note)) ?? made;
      }
      replace(made);
    },
    reject(index: number): void {
      const one = selected();
      if (!one) return;
      const notes = one.notes.map((note, i) => {
        if (i !== index) {
          return note;
        }
        const { proposal: _, ...doubt } = note;
        return doubt;
      });
      replace({ ...one, notes });
    },
    useOther(index: number): void {
      const note = selected()?.notes[index];
      if (note?.detail === undefined) return;
      const other: unknown = JSON.parse(note.detail);
      clearNote(index);
      setValue(note.field, other);
    },
    markGood(): void {
      const one = selected();
      if (!one) return;
      const rows = rowsOf(state);
      const at = rows.indexOf(one);
      const next = rows[at + 1] ?? rows[at - 1];
      replace(withNotes(one, []));
      set({ selected: next?.id ?? one.id });
    },
    toggleLeftOut(): void {
      const one = selected();
      if (!one) return;
      replace({ ...one, leftOut: !one.leftOut });
    },
    /** An entry read from a box: it fills the missing one selected, or is new. */
    take(read: ReviewEntry): void {
      const one = selected();
      if (one?.status === 'missing' && one.kind === read.kind) {
        replace({ ...read, id: one.id });
        return;
      }
      const draft = state.draft!;
      set({ draft: { ...draft, entries: [...draft.entries, read] }, selected: read.id, filter: 'all' });
      save(state.draft!);
    },
  };
}

/** A copy of the entry with the field at `path` set, or gone where emptied. */
function written(entry: ReviewEntry['entry'], path: string, value: unknown): ReviewEntry['entry'] {
  const copy = structuredClone(entry);
  const names = path.split('.');
  const last = names.pop()!;
  let held: Record<string, unknown> = copy;
  for (const name of names) {
    held[name] ??= {};
    held = held[name] as Record<string, unknown>;
  }
  if (value === undefined) {
    delete held[last];
  } else {
    held[last] = value;
  }
  return copy;
}
