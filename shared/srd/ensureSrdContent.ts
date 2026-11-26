import type { DatabasePort } from '../db/DatabasePort';
import { findPackSource } from '../db/repositories/sources';
import { importPack } from '../packs/importPack';
import { SRD_PACK_JSON } from './srdPack';

/** The database carries the SRD on first launch. The pack is generated from
 *  the published 5.2.1 API (see tools/generate-srd-pack.mjs), not typed in by
 *  hand, and goes through the same importer a user's pack does. It is seeded
 *  once; a database that already has the source is left alone, so edits and
 *  later launches stay cheap. */
export async function ensureSrdContent(port: DatabasePort): Promise<void> {
  if ((await findPackSource(port, 'srd-5.2.1')) !== undefined) {
    return;
  }
  await importPack(port, JSON.parse(SRD_PACK_JSON));
}
