import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import type { PackFile } from '../shared/models/ContentPack';
import { judge } from '../shared/pdf-import/selfCheck';
import { proposalFrom } from '../shared/pdf-import/suggest';
import { SRD_PACK_JSON } from '../shared/srd/srdPack';
import { askSuggestionModel, startSuggestionModel } from './reading-model';

/** How often the model's proposal for a sentence is the one the tested
 *  wordings give. Needs the model and its server in one folder. */
const directory = process.env['EMBER_READER_DIR'];

/** Lists in any order, and no price, which the header already gives. */
function said(part: object): string {
  const { points: _, ...rest } = part as { points?: number };
  return JSON.stringify(rest, (_key, value: unknown) => {
    if (Array.isArray(value)) {
      return [...value].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    }
    return value;
  });
}

function sentences(srd: PackFile, spells: { name: string; ref: string }[]): Map<string, object> {
  const features = (srd.species ?? []).flatMap((one) => one.features ?? []);
  const entries = [...features, ...srd.feats ?? [], ...srd.invocations ?? [], ...srd.metamagics ?? []];
  const found = new Map<string, object>();
  for (const { key, name, description } of entries) {
    const feature = { key, name, description: (description ?? '').replaceAll('**', ''), level: null };
    for (const { sentence, ...part } of judge({ species: '', spells, prose: true, feature }).parts) {
      // What only limits uses or opens an action is not something it may propose.
      if (!('uses' in part) && !('action' in part) && !('opens' in part) && !('dice' in part)) {
        found.set(sentence, part);
      }
    }
  }
  return found;
}

describe.skipIf(!directory || !existsSync(join(directory, 'Qwen3-8B-Q4_K_M.gguf')))('suggestions on SRD sentences', () => {
  it('are right at least seven times in ten', async () => {
    const srd = JSON.parse(SRD_PACK_JSON) as PackFile;
    const spells = (srd.spells ?? []).map(({ key, name }) => ({ name, ref: `srd-5.2.1/${key}` }));
    const model = await startSuggestionModel(directory!)!;
    let proposed = 0;
    let right = 0;
    try {
      for (const [sentence, part] of sentences(srd, spells)) {
        const proposal = proposalFrom(sentence, await askSuggestionModel(model.url, sentence), spells);
        if (!proposal) {
          continue;
        }
        proposed++;
        const { pool: _, ...wanted } = part as { pool?: true };
        const { pool: __, ...got } = proposal;
        if (said(got) === said(wanted)) {
          right++;
        } else {
          console.log(`${sentence}\n  ${said(got)}\n  ${said(wanted)}`);
        }
      }
    } finally {
      model.stop();
    }
    console.log(`right ${right} of ${proposed}`);
    expect(right / proposed).toBeGreaterThanOrEqual(0.7);
  }, 900_000);
});
