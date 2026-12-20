import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import { loadSheet } from '../db/repositories/sheet';
import { emptyCharacter } from '../characters/emptyCharacter';
import { saveCharacter } from '../characters/saveCharacter';
import type { PackFile } from '../models/ContentPack';
import { FIXTURE_SQL } from '../testing/pack-fixture';
import { NodeSqlitePort } from '../testing/node-sqlite.port';

import { exportPack } from './exportPack';
import { importPack } from './importPack';
import { packWarnings } from './validatePack';

/** A feat that casts a spell once without a slot: its pool and its free cast
 *  hang from the feat, as a class feature's would. */
const scribePack: PackFile = {
  format: 'ember-codex.pack',
  formatVersion: 1,
  source: {
    key: 'scribes',
    name: 'Scribes',
    version: '1.0.0',
    license: 'CC-BY-4.0',
    attribution: 'Original homebrew, used with permission',
  },
  feats: [
    {
      key: 'scribe',
      name: 'Scribe',
      description: 'You can cast a spell once without a slot.',
      category: 'general',
      resources: [
        {
          key: 'scribe-cast',
          name: 'Scribe Cast',
          max: [{ kind: 'constant', amount: 1 }],
          recovery: [{ event: 'long_rest' }],
        },
      ],
      freeSpells: [{ spell: 'srd-lite/fireball', interval: 'long_rest', resource: 'scribe-cast' }],
      grantedSpells: ['srd-lite/fireball'],
    },
  ],
};

describe('a feat that limits its uses', () => {
  let port: NodeSqlitePort;

  beforeEach(async () => {
    port = new NodeSqlitePort();
    await port.open();
    await runMigrations(port, MIGRATIONS);
    await port.exec(FIXTURE_SQL);
    await importPack(port, scribePack);
  });

  afterEach(async () => {
    await port.close();
  });

  const withFeat = (held: boolean) => {
    const character = {
      ...emptyCharacter('8b1f0000-0000-4000-8000-0000000000bb', 'Scribe'),
      species: 'my-homebrew/elf',
      background: 'my-homebrew/wayfarer',
    };
    if (held) character.originFeats = [{ feat: 'scribes/scribe', origin: 'background' }];
    return character;
  };

  it('has no warning in the pack file', () => {
    expect(packWarnings(scribePack)).toEqual([]);
  });

  it('puts its pool and its free cast on the sheet of a character who holds it', async () => {
    const character = withFeat(true);
    await saveCharacter(port, character);

    const sheet = await loadSheet(port, character.uuid);

    expect(sheet?.resources.map((entry) => entry.ref)).toContain('scribes/scribe-cast');
    expect(sheet?.spellFreeCasts).toContainEqual(
      expect.objectContaining({
        spell: 'srd-lite/fireball',
        interval: 'long_rest',
        resource: 'scribes/scribe-cast',
      }),
    );
  });

  it('leaves both off the sheet of a character who does not', async () => {
    const character = withFeat(false);
    await saveCharacter(port, character);

    const sheet = await loadSheet(port, character.uuid);

    expect(sheet?.resources.map((entry) => entry.ref)).not.toContain('scribes/scribe-cast');
    expect(sheet?.spellFreeCasts ?? []).toEqual([]);
  });

  it('exports the feat with its pool and free cast', async () => {
    const exported = JSON.parse(await exportPack(port, 'scribes'));

    expect(exported.feats[0].resources[0].key).toBe('scribe-cast');
    expect(exported.feats[0].freeSpells).toEqual([
      { spell: 'srd-lite/fireball', interval: 'long_rest', resource: 'scribe-cast' },
    ]);
    expect(exported.feats[0].grantedSpells).toEqual(['srd-lite/fireball']);
  });

  it('keeps the spell it grants on the sheet of a character who holds it', async () => {
    const character = withFeat(true);
    await saveCharacter(port, character);

    const sheet = await loadSheet(port, character.uuid);

    expect(sheet?.spells).toContainEqual(
      expect.objectContaining({ ref: 'srd-lite/fireball', granted: true }),
    );
  });

  it('keeps the spell off the sheet of a character who does not', async () => {
    const character = withFeat(false);
    await saveCharacter(port, character);

    const sheet = await loadSheet(port, character.uuid);

    expect(sheet?.spells.map((entry) => entry.ref)).not.toContain('srd-lite/fireball');
  });
});
