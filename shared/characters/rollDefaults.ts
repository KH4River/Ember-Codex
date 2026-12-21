import type { DatabaseApi } from '../api/DatabaseApi';
import type { AdvantagePreference, RollKind, RollPreferences } from '../models/Advantage';

export function defaultPreference(defaults: RollPreferences, kind: RollKind): AdvantagePreference {
  return defaults[kind] ?? 'never';
}

type DefaultsApi = Pick<DatabaseApi, 'getSettings' | 'setRollPreference'>;

/** The app's advantage habits, under each character's own. */
export function createRollDefaults(api: DefaultsApi) {
  let state: RollPreferences = {};
  let stored: RollPreferences = {};
  const listeners = new Set<() => void>();

  function set(next: RollPreferences): void {
    state = next;
    listeners.forEach((listener) => listener());
  }

  return {
    state: () => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async load(): Promise<void> {
      const settings = await api.getSettings();
      stored = settings.rollPreferences ?? {};
      set(stored);
    },
    async choose(kind: RollKind, preference: AdvantagePreference): Promise<void> {
      set({ ...state, [kind]: preference });
      try {
        await api.setRollPreference(kind, preference);
        stored = { ...stored, [kind]: preference };
      } catch {
        // The picker shows what is stored, unless a later choice has replaced
        // this one.
        if (state[kind] === preference) set({ ...state, [kind]: stored[kind] });
      }
    },
  };
}
