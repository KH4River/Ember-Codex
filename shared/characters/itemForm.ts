import type { CreatedItem, CustomItemInput } from '../models/CustomItem';
import type { CustomItemResult } from './customItems';
import { emptyItem, itemInput, type ItemEdit } from './itemDraft';

export interface ItemFormState {
  draft: CustomItemInput;
  /** Whether the rest of the pack's item surface is shown. */
  full: boolean;
  problems: string[];
  saving: boolean;
}

/** The screen that writes a homebrew item: what is typed, and the save. */
export function createItemForm(api: { create(input: CustomItemInput): Promise<CustomItemResult> }) {
  let state: ItemFormState = { draft: emptyItem(), full: false, problems: [], saving: false };
  const listeners = new Set<() => void>();

  function set(change: Partial<ItemFormState>): void {
    state = { ...state, ...change };
    listeners.forEach((listener) => listener());
  }

  async function write(): Promise<CreatedItem | null> {
    const input = itemInput(state.draft);
    try {
      const result = await api.create(input);
      if (!result.ok) {
        set({ problems: result.problems });
        return null;
      }
      return { ref: result.ref, entry: input };
    } catch (error) {
      set({ problems: [messageOf(error)] });
      return null;
    }
  }

  return {
    state: (): ItemFormState => state,
    update(edit: ItemEdit): void {
      set({ draft: edit(state.draft) });
    },
    setFull(full: boolean): void {
      set({ full });
    },
    /** Null when the item was refused, the write failed, or one is already out. */
    async save(): Promise<CreatedItem | null> {
      if (state.saving) return null;
      set({ problems: [], saving: true });
      const created = await write();
      set({ saving: false });
      return created;
    },
    reset(): void {
      set({ draft: emptyItem(), full: false });
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
