import type { DraftNote } from './types';

export interface Teamed<T> {
  values: T;
  notes: DraftNote[];
  /** The fields the model vouches for, which ends the script's doubt of them. */
  settled: string[];
}

/** Two readings of one thing, the script's and the model's. */
export function team<T extends object>(
  script: T, model: T, possible: (field: string, value: unknown) => boolean,
): Teamed<T> {
  const teamed: Teamed<T> = { values: { ...script }, notes: [], settled: [] };
  const read = script as Record<string, unknown>;
  for (const [field, seen] of Object.entries(model)) {
    const own = read[field];
    const same = JSON.stringify(own) === JSON.stringify(seen);
    if (!possible(field, seen)) {
      teamed.notes.push({ kind: 'readers-differ', field, detail: JSON.stringify(seen) });
      continue;
    }
    teamed.settled.push(field);
    Object.assign(teamed.values, { [field]: seen });
    if (same) {
      continue;
    }
    if (own === undefined || own === null) {
      teamed.notes.push({ kind: 'model-filled', field });
    } else {
      teamed.notes.push({ kind: 'readers-differ', field, detail: JSON.stringify(own) });
    }
  }
  return teamed;
}
