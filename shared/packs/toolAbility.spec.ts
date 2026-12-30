import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase } from '../db/openDatabase';
import type { PackFile, PackTool } from '../models/ContentPack';
import { NodeSqlitePort } from '../testing/node-sqlite.port';
import { exportPack } from './exportPack';
import { importPack } from './importPack';
import { PackValidationError, validatePack } from './validatePack';

const packWith = (tool: PackTool): PackFile => ({
  format: 'ember-codex.pack',
  formatVersion: 1,
  source: { key: 'my-tools', name: 'My Tools', version: '1.0.0', license: null, attribution: null },
  tools: [tool],
});

const KIT: PackTool = { key: 'kit', name: 'Kit', isArtisan: false };

describe("a pack's tool ability", () => {
  let port: NodeSqlitePort;

  const storedAbility = async (): Promise<string | null> => {
    const row = await port.get<{ code: string | null }>(
      `SELECT a.code FROM tool t LEFT JOIN ability a ON a.id = t.ability_id WHERE t.slug = 'kit'`,
    );
    return row!.code;
  };

  beforeEach(async () => {
    port = new NodeSqlitePort();
    await openDatabase(port);
  });

  afterEach(async () => {
    await port.close();
  });

  it('is stored on import and written back on export', async () => {
    await importPack(port, packWith({ ...KIT, ability: 'INT' }));

    expect(await storedAbility()).toBe('INT');
    expect(JSON.parse(await exportPack(port, 'my-tools')).tools).toEqual([{ ...KIT, ability: 'INT' }]);
  });

  it('may be left out, as older packs do', async () => {
    await importPack(port, packWith(KIT));

    expect(await storedAbility()).toBeNull();
    expect(JSON.parse(await exportPack(port, 'my-tools')).tools).toStrictEqual([KIT]);
  });

  it('is refused when it is not an ability', async () => {
    const error = await validatePack(port, packWith({ ...KIT, ability: 'GRIT' as never })).then(
      () => null,
      (thrown: PackValidationError) => thrown,
    );

    expect(error!.problems).toEqual([
      'GRIT is referenced by tool "kit" at tools[0].ability but is not a known ability',
    ]);
  });
});
