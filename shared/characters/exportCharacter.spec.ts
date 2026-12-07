import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import { characterFixture } from '../testing/character-fixture';
import { FIXTURE_SQL } from '../testing/pack-fixture';
import { NodeSqlitePort } from '../testing/node-sqlite.port';
import { exportCharacter } from './exportCharacter';
import { saveCharacter } from './saveCharacter';

describe('exporting a character', () => {
  let port: NodeSqlitePort;

  beforeEach(async () => {
    port = new NodeSqlitePort();
    await port.open();
    await runMigrations(port, MIGRATIONS);
    await port.exec(FIXTURE_SQL);
  });

  afterEach(async () => {
    await port.close();
  });

  it('writes the format envelope around the character', async () => {
    await saveCharacter(port, characterFixture);

    const file = JSON.parse(await exportCharacter(port, characterFixture.uuid));

    expect(file).toEqual({
      format: 'ember-codex.character',
      formatVersion: 1,
      character: characterFixture,
    });
  });

  it('exports the same bytes twice', async () => {
    await saveCharacter(port, characterFixture);

    expect(await exportCharacter(port, characterFixture.uuid)).toBe(
      await exportCharacter(port, characterFixture.uuid),
    );
  });

  it('refuses a uuid that is not stored', async () => {
    await expect(
      exportCharacter(port, '00000000-0000-4000-8000-000000000000'),
    ).rejects.toThrow(/no character/);
  });

  it('refuses it in the language it is given', async () => {
    await expect(
      exportCharacter(port, '00000000-0000-4000-8000-000000000000', 'es'),
    ).rejects.toThrow('no hay ningún personaje guardado con el uuid "00000000-0000-4000-8000-000000000000"');
  });
});
