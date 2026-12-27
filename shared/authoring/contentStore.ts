import type { DatabaseApi } from '../api/DatabaseApi';
import { ITEM_TYPES } from '../characters/homebrewList';
import { matchesName } from '../characters/listRows';
import type { MessageKey } from '../i18n/en';
import type { Locale, MessageRef } from '../i18n/messages';
import {
  CONTENT_KINDS,
  type AuthoringOptions,
  type ContentEntry,
  type ContentKind,
  type PackEntrySummary,
} from '../models/Authoring';
import type { Ref } from '../models/ContentPack';
import type { PackSummary } from '../models/PackSummary';
import type { Translate } from '../packs/diagnostics';
import { packLabel } from '../packs/packsStore';
import { contextMaker } from './context';
import { entryBody, type SavedEntry } from './entryForm';
import type { FormOption } from './form';
import { entryPreview, type EntryPreview } from './preview';

export type ContentApi = Pick<
  DatabaseApi,
  'listPacks' | 'listPackEntries' | 'listAuthoringOptions' | 'loadPackEntry' | 'deletePackEntry'
>;

/** The entry whose preview is shown. */
export interface OpenedEntry {
  summary: PackEntrySummary;
  entry: ContentEntry;
  options: AuthoringOptions;
}

export interface ContentState {
  loaded: boolean;
  packs: PackSummary[];
  entries: PackEntrySummary[];
  /** The pack shown, or empty for every pack of the player's. */
  shown: string;
  query: string;
  openKind: ContentKind | null;
  opened: OpenedEntry | null;
  /** The open entry waits for a yes before it is deleted. */
  confirming: boolean;
  /** Why it could not be. */
  refused: string[];
  notice: MessageRef | null;
}

export type ContentStore = ReturnType<typeof createContentStore>;

/** Everything that can be made or copied, and what can be done with it. */
export function createContentStore(api: ContentApi, locale: () => Locale) {
  let state: ContentState = {
    loaded: false,
    packs: [],
    entries: [],
    shown: '',
    query: '',
    openKind: null,
    opened: null,
    confirming: false,
    refused: [],
    notice: null,
  };
  const listeners = new Set<() => void>();

  function set(change: Partial<ContentState>): void {
    state = { ...state, ...change };
    listeners.forEach((listener) => listener());
  }

  async function read(): Promise<void> {
    const [packs, entries] = await Promise.all([api.listPacks(), api.listPackEntries()]);
    set({ loaded: true, packs, entries });
  }

  /** Reads again, showing a list that has the entry in it. */
  async function readWith(ref: Ref): Promise<void> {
    await read();
    if (!shownEntries(state).some((entry) => entry.ref === ref)) set({ shown: '', query: '' });
  }

  async function open(ref: Ref, kind: ContentKind): Promise<void> {
    const summary = state.entries.find((entry) => entry.ref === ref && entry.kind === kind);
    if (summary === undefined) return;
    const [entry, options] = await Promise.all([
      api.loadPackEntry(kind, ref, false),
      api.listAuthoringOptions(),
    ]);
    if (entry === null) return;
    set({ opened: { summary, entry, options }, openKind: kind, confirming: false, refused: [] });
  }

  return {
    state: (): ContentState => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    read,
    open,
    close(): void {
      set({ opened: null, confirming: false, refused: [] });
    },
    show(pack: string): void {
      set({ shown: pack });
    },
    search(query: string): void {
      set({ query });
    },
    toggleKind(kind: ContentKind): void {
      if (state.openKind === kind) set({ openKind: null });
      else set({ openKind: kind });
    },
    /** Lists a saved entry and says where it went. */
    async saved(ref: Ref, kind: ContentKind): Promise<void> {
      await readWith(ref);
      await open(ref, kind);
    },
    /** Lists a saved entry under its kind and says which pack took it. */
    async listed({ ref, kind }: SavedEntry, pack: string): Promise<void> {
      await readWith(ref);
      set({ openKind: kind, notice: { key: 'authoring.saved', values: { pack } } });
    },
    say(notice: MessageRef | null): void {
      set({ notice });
    },
    askDelete(): void {
      set({ confirming: true, refused: [], notice: null });
    },
    keep(): void {
      set({ confirming: false, refused: [] });
    },
    /** Whether the open entry is gone. */
    async remove(): Promise<boolean> {
      const { opened } = state;
      if (opened === null) return false;
      const { kind, ref, name } = opened.summary;
      const result = await api.deletePackEntry(kind, ref, locale());
      if (!result.ok) {
        set({ refused: result.problems, confirming: false });
        return false;
      }
      set({
        opened: null,
        confirming: false,
        notice: { key: 'authoring.deleted', values: { name } },
      });
      await read();
      return true;
    },
  };
}

// ---- What a view draws ----

export interface ContentRow {
  ref: Ref;
  kind: ContentKind;
  name: string;
  /** Its pack or its class, when the name alone does not say. */
  detail: string | null;
  selected: boolean;
}

export interface ContentGroup {
  kind: ContentKind;
  title: string;
  open: boolean;
  sections: { title: string | null; rows: ContentRow[] }[];
}

/** The kinds that have something to show, each with its rows. */
export function contentGroups(state: ContentState, t: Translate): ContentGroup[] {
  const shown = shownEntries(state);
  const searching = state.query.trim() !== '';
  return CONTENT_KINDS.flatMap((kind) => {
    const entries = shown.filter((entry) => entry.kind === kind);
    if (entries.length === 0) return [];
    const group: ContentGroup = {
      kind,
      title: `${t({ key: `authoring.kinds.${kind}` })} ${entries.length}`,
      open: searching || state.openKind === kind,
      sections: sectionsOf(entries).map(({ title, entries: under }) => ({
        title: titleText(title, t),
        rows: under.map((entry) => contentRow(entry, state, t)),
      })),
    };
    return [group];
  });
}

function shownEntries({ entries, packs, shown, query }: ContentState): PackEntrySummary[] {
  const own = new Set(packs.filter(({ isOwn }) => isOwn).map(({ slug }) => slug));
  return entries.filter(({ pack, name }) => {
    if (!matchesName(name, query)) return false;
    if (shown === '') return own.has(pack);
    return pack === shown;
  });
}

/** Items go under their type; every other kind is one list. */
function sectionsOf(
  entries: PackEntrySummary[],
): { title: MessageKey | null; entries: PackEntrySummary[] }[] {
  if (entries[0]?.kind !== 'item') return [{ title: null, entries }];
  return ITEM_TYPES.map(({ type, label }) => ({
    title: label,
    entries: entries.filter(({ itemType }) => itemType === type),
  })).filter((section) => section.entries.length > 0);
}

function titleText(title: MessageKey | null, t: Translate): string | null {
  if (title === null) return null;
  return t({ key: title });
}

function contentRow(
  { ref, kind, name, pack, className }: PackEntrySummary,
  { packs, shown, opened }: ContentState,
  t: Translate,
): ContentRow {
  const details: string[] = [];
  if (className !== null) details.push(className);
  const owner = packs.find(({ slug }) => slug === pack);
  if (shown === '' && owner !== undefined) details.push(packLabel(owner, t));
  return {
    ref,
    kind,
    name,
    detail: details.join(' · ') || null,
    selected: opened?.summary.ref === ref && opened.summary.kind === kind,
  };
}

export function openedPreview(
  { summary, entry, options }: OpenedEntry,
  t: Translate,
): EntryPreview {
  const context = contextMaker(options, t)(summary.kind, entry);
  return entryPreview(entry, entryBody(summary.kind, entry, context));
}

/** What the "Show" field offers. */
export function shownOptions({ packs }: ContentState, t: Translate): FormOption[] {
  return [
    { value: '', label: t({ key: 'authoring.myPacks' }) },
    ...packs.map((pack) => ({ value: pack.slug, label: packLabel(pack, t) })),
  ];
}

export function kindOptions(t: Translate): { kind: ContentKind; label: string }[] {
  return CONTENT_KINDS.map((kind) => ({ kind, label: t({ key: `authoring.kind.${kind}` }) }));
}

/** Only an entry in a pack of the player's can be edited or deleted. */
export function isEditable({ packs }: ContentState, { pack }: PackEntrySummary): boolean {
  return packs.some(({ slug, isOwn }) => slug === pack && isOwn);
}

/** Why the list has nothing in it, or null when it has. */
export function emptyText(state: ContentState, t: Translate): string | null {
  if (!state.loaded || shownEntries(state).length > 0) return null;
  const query = state.query.trim();
  if (query !== '') return t({ key: 'authoring.noMatch', values: { query } });
  if (state.shown !== '') return t({ key: 'authoring.emptyPack' });
  return t({ key: 'authoring.empty' });
}
