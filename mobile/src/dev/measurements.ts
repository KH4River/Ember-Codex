import type { DatabaseApi } from '../../../shared/api/DatabaseApi';
import { quickBuildCharacter } from '../../../shared/characters/quickBuild';

export interface Measurement {
  seconds: number;
  worstReadMs: number;
  /** Absent when no write was asked for. */
  writeWaitMs?: number;
}

/** The character whose sheet is read while a job runs. */
export async function ensureBenchCharacter(api: DatabaseApi): Promise<string> {
  const [existing] = await api.listCharacters();
  if (existing) {
    return existing.uuid;
  }
  const classes = await api.listClasses();
  const [species] = (await api.listOrigins()).species;
  const result = quickBuildCharacter(
    { uuid: crypto.randomUUID(), name: 'Bench', classRef: classes[0].ref, speciesRef: species.ref },
    {
      classes,
      content: await api.listCreationContent(),
      options: await api.listClassOptions(classes[0].ref),
      species: await api.getSpeciesDetail(species.ref),
    }
  );
  if (!result) {
    throw new Error('Quick Build found no class.');
  }
  return api.saveCharacter(result.character);
}

/** Times `job`, and how long the screens would wait on the database meanwhile:
 *  a sheet read every half second, and with `save` one write after a second.
 *  Reads asked for after a write wait for it, so the two cases differ. */
export async function measureDuring(
  api: DatabaseApi,
  uuid: string,
  job: () => Promise<unknown>,
  now: () => number,
  { save }: { save: boolean }
): Promise<Measurement> {
  const { uiAccent } = await api.getSettings();
  const calls: Promise<void>[] = [];
  let worstReadMs = 0;
  let writeWaitMs: number | undefined;

  async function timed(call: () => Promise<unknown>, keep: (ms: number) => void) {
    const from = now();
    await call();
    keep(now() - from);
  }

  const started = now();
  const reads = setInterval(() => {
    calls.push(
      timed(
        () => api.loadSheet(uuid),
        (ms) => (worstReadMs = Math.max(worstReadMs, ms))
      )
    );
  }, 500);
  let write: ReturnType<typeof setTimeout> | undefined;
  if (save) {
    writeWaitMs = 0;
    write = setTimeout(() => {
      calls.push(
        timed(
          () => api.setUiAccent(uiAccent),
          (ms) => (writeWaitMs = ms)
        )
      );
    }, 1000);
  }

  try {
    await job();
  } finally {
    clearInterval(reads);
    clearTimeout(write);
  }
  const seconds = (now() - started) / 1000;
  await Promise.all(calls);
  return { seconds, worstReadMs, writeWaitMs };
}
