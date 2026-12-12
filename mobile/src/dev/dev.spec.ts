import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { nodeConnection } from '../testing/node-connection';
import { createDatabase } from '../data/createDatabase';
import { OpSqlitePort } from '../data/OpSqlitePort';
import { benchPack } from './benchPack';
import { createGapMeter } from './gapMeter';
import { ensureBenchCharacter, measureDuring } from './measurements';

describe('device measurements', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ember-dev-'));
  const port = () => new OpSqlitePort(() => nodeConnection(join(directory, 'dev.db')));
  const ports = { writer: port(), reader: port(), bulk: port() };
  const database = createDatabase(ports, 'en');

  beforeAll(() => database.boot(), 60_000);

  afterAll(async () => {
    await Promise.all(Object.values(ports).map((open) => open.close()));
    rmSync(directory, { recursive: true, force: true });
  });

  it('builds a bench pack the importer accepts', async () => {
    const result = await database.api.importPack(benchPack(50));

    expect(result.status).toBe('ok');
  });

  it('reports the longest gap between ticks', () => {
    const times = [0, 16, 200, 216];
    const meter = createGapMeter(() => times.shift() ?? 0);

    meter.tick();
    meter.tick();
    meter.tick();
    meter.tick();

    expect(meter.worst()).toBe(184);
  });

  it('builds the bench character once', async () => {
    const first = await ensureBenchCharacter(database.api);
    const second = await ensureBenchCharacter(database.api);

    expect(second).toBe(first);
    expect(await database.api.loadSheet(first)).not.toBeNull();
  });

  it('times a job with the reads and the write made beside it', async () => {
    const uuid = await ensureBenchCharacter(database.api);

    const result = await measureDuring(
      database.api,
      uuid,
      () => database.api.exportBundle(),
      () => performance.now(),
      { save: true }
    );

    expect(result.seconds).toBeGreaterThanOrEqual(0);
    expect(result.worstReadMs).toBeGreaterThanOrEqual(0);
    expect(result.writeWaitMs).toBeGreaterThanOrEqual(0);
  });

  it('asks for no write unless told to save', async () => {
    const uuid = await ensureBenchCharacter(database.api);
    const writes = vi.spyOn(database.api, 'setUiAccent');

    const result = await measureDuring(
      database.api,
      uuid,
      () => new Promise((resolve) => setTimeout(resolve, 1200)),
      () => performance.now(),
      { save: false }
    );

    expect(writes).not.toHaveBeenCalled();
    expect(result.writeWaitMs).toBeUndefined();
  });
});
