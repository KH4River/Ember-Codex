import type { DatabasePort } from '../db/DatabasePort';
import { usagesOfRemovedRows, type RemovedRowUsage } from '../db/repositories/character-usage';
import { deletePackSource, findPackSource } from '../db/repositories/sources';
import { defaultTranslate, tableName, type Translate } from './diagnostics';

/** Removal is a user action with an expected refusal, so "in use" comes back as
 *  blockers rather than an exception. Only an unknown slug throws. */

export type PackRemoval = { removed: true } | { removed: false; blockers: string[] };

export async function removePack(
  port: DatabasePort,
  slug: string,
  t: Translate = defaultTranslate,
): Promise<PackRemoval> {
  const source = await findPackSource(port, slug);
  if (source === undefined) {
    throw new Error(t({ key: 'pack.remove.unknown', values: { slug } }));
  }

  const removed = await usagesOfRemovedRows(port, source.id, new Map());
  if (removed.length > 0) {
    return { removed: false, blockers: removalBlockers(slug, removed, t) };
  }

  try {
    await deletePackSource(port, source.id);
    return { removed: true };
  } catch {
    return {
      removed: false,
      blockers: [t({ key: 'pack.remove.inUse', values: { slug } })],
    };
  }
}

/** A named usage is the useful answer; the cascade's bare foreign-key error is
 *  the fallback for whatever the usage table does not cover. */
function removalBlockers(
  slug: string,
  removed: RemovedRowUsage[],
  t: Translate,
): string[] {
  return removed.map(({ table, slug: rowSlug, usage }) =>
    t({
      key: 'pack.remove.usedBy',
      values: {
        pack: slug,
        table: tableName(table, t),
        row: rowSlug,
        character: usage.character,
        via: usage.via,
      },
    }),
  );
}
