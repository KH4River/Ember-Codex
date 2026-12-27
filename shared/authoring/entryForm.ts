import type { DatabaseApi } from '../api/DatabaseApi';
import { EN } from '../i18n/en';
import { hasMessage, type Locale } from '../i18n/messages';
import type {
  AuthoringOptions,
  ContentEntries,
  ContentEntry,
  ContentKind,
  PackDetails,
  SaveTarget,
} from '../models/Authoring';
import type { Ref } from '../models/ContentPack';
import { CUSTOM_SOURCE_SLUG } from '../models/CustomItem';
import type { PackSummary } from '../models/PackSummary';
import type { Translate } from '../packs/diagnostics';
import { NEW_PACK, packLabel } from '../packs/packsStore';
import { withTable, type CastingTable } from './classForm';
import { contextMaker, type FormContext } from './context';
import { ENTRY_BODIES } from './entryBodies';
import { fieldProblems, wholeEntry, type Edit, type FormBody, type FormOption } from './form';
import { newEntry } from './newEntries';

export type EntryFormApi = Pick<
  DatabaseApi,
  'listPacks' | 'listPackEntries' | 'listAuthoringOptions' | 'loadPackEntry' | 'savePackEntry'
>;

/** How a form opens: empty, on an entry of the player's, or on a copy. */
export type EntryStart = { mode: 'new' } | { mode: 'edit' | 'copy'; ref: Ref };

export interface SavedEntry<K extends ContentKind = ContentKind> {
  kind: K;
  ref: Ref;
  entry: ContentEntries[K];
}

export interface EntryFormState {
  kind: ContentKind;
  mode: EntryStart['mode'];
  /** The name the entry had when the form opened. */
  opened: string;
  /** The saved entry it writes over, or null for one not saved yet. */
  ref: Ref | null;
  draft: ContentEntry;
  /** Null until everything a field may offer has been read. */
  options: AuthoringOptions | null;
  /** The player's own packs, and what a new entry may start from. */
  packs: PackSummary[];
  starts: FormOption[];
  startedFrom: string;
  /** The pack it is saved in, or null for the one being named. */
  pack: string | null;
  newPack: PackDetails;
  changed: boolean;
  saving: boolean;
  problems: string[];
  /** The name of the pack the last save went to. */
  savedIn: string | null;
}

export type EntryForm = ReturnType<typeof createEntryForm>;

/** The own pack the last entry was saved in, offered first the next time. */
let lastPack: string = CUSTOM_SOURCE_SLUG;

/** The form that writes one entry: what is typed, where it goes, and the save. */
export function createEntryForm(
  api: EntryFormApi,
  kind: ContentKind,
  start: EntryStart,
  locale: () => Locale,
  t: Translate,
) {
  let state: EntryFormState = {
    kind,
    mode: start.mode,
    opened: '',
    ref: null,
    draft: newEntry(kind, t),
    options: null,
    packs: [],
    starts: [],
    startedFrom: '',
    pack: lastPack,
    newPack: NEW_PACK,
    changed: false,
    saving: false,
    problems: [],
    savedIn: null,
  };
  const listeners = new Set<() => void>();

  function set(change: Partial<EntryFormState>): void {
    state = { ...state, ...change };
    listeners.forEach((listener) => listener());
  }

  async function open(): Promise<void> {
    const [options, packs, entries] = await Promise.all([
      api.listAuthoringOptions(),
      api.listPacks(),
      api.listPackEntries(),
    ]);
    const names = new Map(packs.map((pack) => [pack.slug, packLabel(pack, t)]));
    const starts = entries
      .filter((entry) => entry.kind === kind)
      .map(({ ref, name, pack }) => ({ value: ref, label: name, hint: names.get(pack) }));
    const own = packs.filter(({ isOwn }) => isOwn);
    set({ options, packs: own, starts, pack: firstPack(own) });
    if (start.mode !== 'new') await openEntry(start.mode, start.ref);
  }

  async function openEntry(mode: 'edit' | 'copy', ref: Ref): Promise<void> {
    const draft = await api.loadPackEntry(kind, ref, mode === 'copy');
    if (draft === null) return;
    set({ draft, opened: draft.name });
    if (mode === 'edit') set({ ref, pack: packOf(ref) });
  }

  function target(): SaveTarget {
    if (state.pack === null) return { newPack: state.newPack };
    return { pack: state.pack };
  }

  async function write(): Promise<SavedEntry | null> {
    const { draft: entry } = state;
    const result = await api.savePackEntry({ target: target(), kind, entry }, locale());
    if (!result.ok) {
      const problems = result.problems.map((problem) => readableProblem(problem, entry, t));
      set({ problems });
      return null;
    }
    lastPack = packOf(result.ref);
    const packs = (await api.listPacks()).filter(({ isOwn }) => isOwn);
    const pack = packs.find(({ slug }) => slug === lastPack);
    set({
      packs,
      pack: lastPack,
      newPack: NEW_PACK,
      mode: 'edit',
      ref: result.ref,
      opened: entry.name,
      changed: false,
      savedIn: pack && packLabel(pack, t),
    });
    return { kind, ref: result.ref, entry };
  }

  return {
    state: (): EntryFormState => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    open,
    edit(edit: Edit): void {
      set({ draft: edit(state.draft), changed: true, savedIn: null });
    },
    /** Empty chooses the pack being named. */
    choosePack(slug: string): void {
      set({ pack: slug || null });
    },
    nameNewPack(change: Partial<PackDetails>): void {
      set({ newPack: { ...state.newPack, ...change } });
    },
    /** Fills an untouched form with a copy of `ref`, or empties it. */
    async startFrom(ref: Ref | ''): Promise<void> {
      if (state.changed) return;
      set({ startedFrom: ref });
      if (ref === '') {
        set({ draft: newEntry(kind, t) });
        return;
      }
      const draft = await api.loadPackEntry(kind, ref, true);
      if (draft !== null && !state.changed) set({ draft });
    },
    /** Takes the spell table of an installed class. */
    async sameTableAs(ref: Ref): Promise<void> {
      const from = await api.loadPackEntry('class', ref, false);
      if (from === null) return;
      const table: CastingTable = from;
      set({
        draft: withTable(state.draft as ContentEntry & CastingTable, table),
        changed: true,
      });
    },
    /** Null when it was refused or a save is already out. */
    async save(): Promise<SavedEntry | null> {
      if (state.saving || state.options === null) return null;
      const problems = unfinished(state, state.options, t);
      set({ problems, savedIn: null });
      if (problems.length > 0) return null;
      set({ saving: true });
      try {
        return await write();
      } catch (error) {
        set({ problems: [messageOf(error)] });
        return null;
      } finally {
        set({ saving: false });
      }
    },
  };
}

function firstPack(own: PackSummary[]): string | null {
  const last = own.find(({ slug }) => slug === lastPack);
  return (last ?? own[0])?.slug ?? null;
}

function packOf(ref: Ref): string {
  return ref.slice(0, ref.indexOf('/'));
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

// ---- What a view draws ----

export function formTitle({ kind, mode, opened }: EntryFormState, t: Translate): string {
  if (mode === 'edit') return t({ key: 'authoring.editTitle', values: { name: opened } });
  if (mode === 'copy') return t({ key: 'authoring.copyTitle', values: { name: opened } });
  return t({ key: `authoring.newKind.${kind}` });
}

/** The packs an entry can go to. The empty value is the one to be named. */
export function packOptions({ packs }: EntryFormState, t: Translate): FormOption[] {
  return [
    ...packs.map((pack) => ({ value: pack.slug, label: packLabel(pack, t) })),
    { value: '', label: t({ key: 'authoring.newPack' }) },
  ];
}

/** An entry already saved stays in its pack; a copy can go to another. */
export function fixedPack({ mode, pack, packs }: EntryFormState, t: Translate): string | null {
  if (mode !== 'edit') return null;
  const found = packs.find(({ slug }) => slug === pack);
  if (found === undefined) return null;
  return packLabel(found, t);
}

/** Whether closing the form loses something typed, a pack's name included. */
export function hasUnsaved({ changed, pack, newPack }: EntryFormState): boolean {
  return changed || (pack === null && newPack.name.trim() !== '');
}

/** Only an untouched new form can start from something else. */
export function canStartFrom({ mode, changed, starts }: EntryFormState): boolean {
  return mode === 'new' && !changed && starts.length > 0;
}

/** The classes whose spell table can be taken. */
export function tableOptions({ options }: EntryFormState): FormOption[] {
  if (options === null) return [];
  return options.rows.class.map(({ ref, name, detail }) => ({
    value: ref,
    label: name,
    hint: detail ?? undefined,
  }));
}

export function entryBody(kind: ContentKind, draft: ContentEntry, context: FormContext): FormBody {
  const body = ENTRY_BODIES[kind] as (
    place: ReturnType<typeof wholeEntry>,
    context: FormContext,
  ) => FormBody;
  return body(wholeEntry(draft), context);
}

// ---- Problems ----

function unfinished(
  { kind, draft }: EntryFormState,
  options: AuthoringOptions,
  t: Translate,
): string[] {
  const body = entryBody(kind, draft, contextMaker(options, t)(kind, draft));
  return fieldProblems(body).map(({ kind: problem, trail }) =>
    t({ key: `authoring.problem.${problem}`, values: { field: trail.join(' › ') } }),
  );
}

/** The path a check gives to a place in the entry, which is always the first
 *  of its collection. */
const ENTRY_PATH = /\b[a-zA-Z]+\[0\]((?:\.\w+|\[\d+\])*)/g;

/** Says where a problem is by the names the player gave. */
function readableProblem(problem: string, entry: ContentEntry, t: Translate): string {
  return problem.replace(ENTRY_PATH, (_path, inside: string) => namedPath(inside, entry, t));
}

function namedPath(path: string, entry: ContentEntry, t: Translate): string {
  const trail = [entry.name];
  let at: unknown = entry;
  for (const [step] of path.matchAll(/\w+/g)) {
    at = (at as Record<string, unknown> | undefined)?.[step];
    if (/^\d+$/.test(step)) trail.push(...nameOf(at));
    else trail.push(...labelOf(step, at, t));
  }
  return trail.join(' › ');
}

function nameOf(value: unknown): string[] {
  const { name } = (value ?? {}) as { name?: unknown };
  if (typeof name === 'string' && name !== '') return [name];
  return [];
}

/** A list is left out: the record inside it says more. */
function labelOf(step: string, value: unknown, t: Translate): string[] {
  const key = `form.${step}`;
  if (Array.isArray(value) && nameOf(value[0]).length > 0) return [];
  if (hasMessage(EN, key)) return [t({ key })];
  return [];
}
