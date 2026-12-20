import { EN } from '../i18n/en';
import { renderDisplay } from '../i18n/messages';
import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import type { Character } from '../models/Character';
import type { PackFile } from '../models/ContentPack';
import { emptyCharacter } from '../characters/emptyCharacter';
import { saveCharacter } from '../characters/saveCharacter';
import { importPack } from './importPack';
import { FIXTURE_SQL } from '../testing/pack-fixture';
import { characterFixture } from '../testing/character-fixture';
import { NodeSqlitePort } from '../testing/node-sqlite.port';
import { loadSheet } from '../db/repositories/sheet';
import { resourceTotal, rollDice, seededRandom } from '../characters/combat';
import { exportPack } from './exportPack';

/** A pack the app has never seen: its class has a resource, one attack and one
 *  feature the app cannot compute. Nothing in `shared/` names the class, so a
 *  green test here is the "no code for the class" claim. */
const permissivePack: PackFile = {
  format: 'ember-codex.pack',
  formatVersion: 1,
  source: {
    key: 'oracle',
    name: 'The Oracle',
    version: '1.0.0',
    license: 'CC-BY-4.0',
    attribution: 'Original homebrew, used with permission',
  },
  classes: [
    {
      key: 'oracle',
      name: 'Oracle',
      hitDie: 8,
      spellcastingAbility: null,
      castingProgression: 'none',
      slotRecovery: null,
      skills: [],
      tools: [],
      armourTypes: [],
      weaponCategories: [],
      features: [
        {
          key: 'oracle-cards',
          name: 'Fate Cards',
          description: 'You hold three cards of fate and regain them on a short rest.',
          level: 1,
          resources: [
            {
              key: 'fate-cards',
              name: 'Fate Cards',
              max: [],
              maxByLevel: [
                { level: 1, max: 3 },
                { level: 5, max: 4 },
              ],
              recovery: [{ event: 'short_rest' }, { event: 'long_rest', fromLevel: 5, restDice: '1d4' }],
            },
          ],
        },
        {
          key: 'oracle-bolt',
          name: 'Fate Bolt',
          description: 'You hurl a bolt of force at a creature you can see.',
          level: 1,
          actions: [
            {
              key: 'fate-bolt',
              name: 'Fate Bolt',
              activation: 'action',
              costs: [{ kind: 'resource', resource: 'fate-cards', amount: 1 }],
              steps: [
                {
                  kind: 'attack',
                  ability: 'CHA',
                  proficient: true,
                  damage: [{ dice: '1d8', type: 'force' }],
                },
              ],
            },
          ],
        },
        {
          key: 'oracle-whisper',
          name: 'Whisper',
          description: 'Ask the GM one question about the scene. The answer is prose.',
          level: 1,
          actions: [
            {
              key: 'whisper',
              name: 'Whisper',
              activation: 'manual',
              note: 'Ask one question; the GM answers. The app cannot resolve it.',
            },
          ],
        },
      ],
      subclasses: [
        {
          key: 'fate-binder',
          name: 'Fate Binder',
          unlockLevel: 3,
          spellcastingAbility: 'CHA',
          castingProgression: 'third',
          cantripCounts: [{ level: 3, cantrips: 2 }],
          preparedCounts: [{ level: 3, maxPrepared: 3 }],
        },
      ],
    },
  ],
};

describe('a pack the app has no code for', () => {
  let port: NodeSqlitePort;

  beforeEach(async () => {
    port = new NodeSqlitePort();
    await port.open();
    await runMigrations(port, MIGRATIONS);
    await port.exec(FIXTURE_SQL);
    await importPack(port, permissivePack);
  });

  afterEach(async () => {
    await port.close();
  });

  const oracle = (): Character => ({
    ...emptyCharacter('8b1f0000-0000-4000-8000-0000000000aa', 'Seer'),
    species: 'my-homebrew/elf',
    variant: 'my-homebrew/high-elf',
    background: 'my-homebrew/wayfarer',
    skills: [{ skill: 'my-homebrew/skyriding', proficient: true, expertise: false }],
    tools: [{ tool: 'my-homebrew/smiths-tools', proficient: true }],
    classes: [{ class: 'oracle/oracle', level: 1, subclass: null }],
  });

  it('creates, saves and reads the sheet without a code change', async () => {
    const character = oracle();
    await saveCharacter(port, character);

    const sheet = await loadSheet(port, character.uuid);
    if (sheet === undefined) throw new Error('the character did not load');

    const cards = sheet.resources.find((entry) => entry.ref === 'oracle/fate-cards');
    if (cards === undefined) throw new Error('the resource did not import');
    expect(
      resourceTotal(cards, {
        characterLevel: 1,
        classLevel: () => 1,
        abilityModifier: () => 0,
        proficiencyBonus: 2,
      }),
    ).toBe(3);
    expect(cards.maxByLevel).toEqual([
      { level: 1, max: 3 },
      { level: 5, max: 4 },
    ]);
    expect(cards.level).toBe(1);
    expect(cards.recovery).toEqual([
      { event: 'long_rest', fromLevel: 5, restDice: '1d4' },
      { event: 'short_rest' },
    ]);

    const exported = JSON.parse(await exportPack(port, 'oracle'));
    const exportedClass = exported.classes.find(
      (entry: { key: string }) => entry.key === 'oracle',
    );
    const exportedCards = exportedClass.features.find(
      (entry: { key: string }) => entry.key === 'oracle-cards',
    ).resources[0];
    expect(exportedCards.maxByLevel).toEqual([
      { level: 1, max: 3 },
      { level: 5, max: 4 },
    ]);
    expect(exportedCards.recovery).toEqual([
      { event: 'long_rest', fromLevel: 5, restDice: '1d4' },
      { event: 'short_rest' },
    ]);

    const bolt = sheet.actions.find((entry) => entry.ref === 'oracle/fate-bolt');
    if (bolt === undefined) throw new Error('the attack did not import');
    expect(bolt.costs.map((cost) => renderDisplay(EN, cost.label))).toEqual([
      '1 Fate Cards',
    ]);
    expect(bolt.steps).toEqual([
      expect.objectContaining({
        kind: 'attack',
        ability: 'CHA',
        proficiency: 'weapon',
        damage: [{ dice: '1d8', type: 'force' }],
      }),
    ]);

    const roll = rollDice('1d8', seededRandom('oracle'));
    expect(roll?.total).toBeGreaterThanOrEqual(1);
    expect(roll?.total).toBeLessThanOrEqual(8);
  });

  it('adds a third-caster subclass to the shared caster level', async () => {
    const character: Character = {
      ...oracle(),
      classes: [
        { class: 'oracle/oracle', level: 3, subclass: 'oracle/fate-binder' },
      ],
    };
    await saveCharacter(port, character);

    const sheet = await loadSheet(port, character.uuid);
    expect(sheet?.spellSlotMax).toEqual([
      { pool: 'spellcasting', level: 1, max: 2 },
    ]);
  });

  it('does not lend another character the oracle’s resources or actions', async () => {
    await saveCharacter(port, characterFixture);

    const sheet = await loadSheet(port, characterFixture.uuid);

    expect(sheet?.resources).toEqual([]);
    expect(sheet?.actions.some((entry) => entry.ref.startsWith('oracle/'))).toBe(false);
  });

  it('keeps a prose-only feature as a manual button', async () => {
    const character = oracle();
    await saveCharacter(port, character);

    const sheet = await loadSheet(port, character.uuid);
    const whisper = sheet?.actions.find((entry) => entry.ref === 'oracle/whisper');
    if (whisper === undefined) throw new Error('the manual action did not import');

    expect(whisper.activation).toBe('manual');
    expect(whisper.steps).toEqual([]);
    expect(whisper.note === null ? '' : renderDisplay(EN, whisper.note)).toContain(
      'The app cannot resolve it.',
    );
  });
});
