import { runMigrations } from '../migrate';
import { MIGRATIONS } from '../migrations.generated';
import { FIXTURE_SQL } from '../../testing/pack-fixture';
import { NodeSqlitePort } from '../../testing/node-sqlite.port';
import { listClasses, listCreationContent, listOrigins } from './creation-choices';

/** A creation selector must offer only content the database has, and it must
 *  offer it by the portable reference the character stores. */
describe('creation choices', () => {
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

  it('offers species, their variants and backgrounds by pack reference', async () => {
    const origins = await listOrigins(port);

    expect(origins.species).toEqual([
      {
        ref: 'my-homebrew/elf',
        name: 'Elf',
        variants: [{ ref: 'my-homebrew/high-elf', name: 'High Elf' }],
      },
      { ref: 'my-homebrew/human', name: 'Human', variants: [] },
    ]);
    expect(origins.backgrounds).toEqual([
      { ref: 'my-homebrew/wayfarer', name: 'Wayfarer' },
    ]);
  });

  it('nests each subclass under the class that owns it', async () => {
    const classes = await listClasses(port);

    expect(classes.map((entry) => entry.ref)).toEqual([
      'my-homebrew/fighter',
      'my-homebrew/star-priest',
    ]);
    expect(classes[0].hitDie).toBe(10);
    expect(classes[0].savingThrows).toEqual(['STR', 'CON']);
    expect(classes[0].skills).toEqual([{ ref: 'my-homebrew/skyriding', name: 'Skyriding' }]);
    expect(classes[0].skillChoice).toEqual({
      choose: 1,
      from: [{ ref: 'my-homebrew/stealth', name: 'Stealth' }],
    });
    expect(classes[0].subclasses).toEqual([
      {
        ref: 'my-homebrew/champion',
        name: 'Champion',
        unlockLevel: 3,
        skills: [{ ref: 'my-homebrew/skyriding', name: 'Skyriding' }],
        tools: [{ ref: 'my-homebrew/smiths-tools', name: "Smith's Tools" }],
      },
    ]);
    expect(classes[1].subclasses).toEqual([]);
  });

  it('offers the remaining steps with global vocabulary bare and pack rows qualified', async () => {
    const content = await listCreationContent(port);

    expect(content.skills).toEqual([
      { ref: 'my-homebrew/skyriding', name: 'Skyriding' },
      { ref: 'my-homebrew/stealth', name: 'Stealth' },
    ]);
    expect(content.tools).toEqual([
      { ref: 'my-homebrew/smiths-tools', name: "Smith's Tools" },
      { ref: 'my-homebrew/thieves-tools', name: "Thieves' Tools" },
    ]);
    expect(content.items.map((entry) => entry.ref)).toContain('my-homebrew/longsword');
    expect(content.conditions).toContainEqual({ ref: 'frightened', name: 'Frightened' });
    expect(content.conditions).toContainEqual({ ref: 'my-homebrew/marked', name: 'Marked' });
  });

  it('reads the background ability and Origin feat pools', async () => {
    const content = await listCreationContent(port);

    expect(content.backgrounds).toEqual([
      {
        ref: 'my-homebrew/wayfarer',
        abilities: ['DEX', 'CON', 'WIS'],
        originFeats: [{ ref: 'my-homebrew/alert', name: 'Alert' }],
        skills: [{ ref: 'my-homebrew/skyriding', name: 'Skyriding' }],
        tools: [{ ref: 'my-homebrew/smiths-tools', name: "Smith's Tools" }],
      },
    ]);
  });
});
