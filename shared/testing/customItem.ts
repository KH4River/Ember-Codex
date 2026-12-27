import type { DatabasePort } from '../db/DatabasePort';
import type { SaveEntryResult } from '../models/Authoring';
import { CUSTOM_SOURCE_SLUG, type CustomItemInput } from '../models/CustomItem';
import { newKey } from '../packs/copyEntry';
import { savePackEntry } from '../packs/ownPacks';

/** Writes an item the way the form does, into the pack for one-off items. */
export function createCustomItem(
  port: DatabasePort,
  input: CustomItemInput,
): Promise<SaveEntryResult> {
  return savePackEntry(
    port,
    {
      target: { pack: CUSTOM_SOURCE_SLUG },
      kind: 'item',
      entry: { ...input, key: newKey() },
    },
    'en',
  );
}
