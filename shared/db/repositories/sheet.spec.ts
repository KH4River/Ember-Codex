import { runMigrations } from '../migrate';
import { MIGRATIONS } from '../migrations.generated';
import type { Character } from '../../models/Character';
import type {
  ActiveEffect,
  CharacterResource,
  SheetCombatSave,
} from '../../models/Sheet';
import { characterFixture } from '../../testing/character-fixture';
import { FIXTURE_SQL } from '../../testing/pack-fixture';
import { NodeSqlitePort } from '../../testing/node-sqlite.port';
import { saveCharacter } from '../../characters/saveCharacter';
import { exportCharacter } from '../../characters/exportCharacter';
import { loadSheet, saveCombatState } from './sheet';

/** The sheet's database half: the caster table, the pact pool, resources,
 *  active effects and the state the tracker saves. The character fixture points
 *  at the fixture pack, so every ref below resolves against real rows. */
const SHEET_SQL = `
INSERT INTO class (source_id, slug, name, hit_die, casting_progression) VALUES
  ((SELECT id FROM source WHERE slug = 'my-homebrew'), 'half-caster', 'Half Caster', 8, 'half'),
  ((SELECT id FROM source WHERE slug = 'my-homebrew'), 'warlock', 'Warlock', 8, 'pact');

INSERT INTO subclass
  (source_id, slug, name, class_id, unlock_level, casting_progression)
VALUES
  ((SELECT id FROM source WHERE slug = 'my-homebrew'), 'eldritch-knight',
   'Eldritch Knight', (SELECT id FROM class WHERE slug = 'fighter'), 3, 'third');

INSERT INTO class_spell_slot (class_id, class_level, slot_level, slot_count) VALUES
  ((SELECT id FROM class WHERE slug = 'warlock'), 1, 1, 1),
  ((SELECT id FROM class WHERE slug = 'warlock'), 2, 1, 2);

INSERT INTO resource (source_id, slug, name, class_id, display_order) VALUES
  ((SELECT id FROM source WHERE slug = 'my-homebrew'), 'ki', 'Ki',
   (SELECT id FROM class WHERE slug = 'star-priest'), 1),
  ((SELECT id FROM source WHERE slug = 'my-homebrew'), 'half-charge', 'Half Charge',
   (SELECT id FROM class WHERE slug = 'half-caster'), 2);

INSERT INTO feature (source_id, slug, name, description, level, class_id) VALUES
  ((SELECT id FROM source WHERE slug = 'my-homebrew'), 'fighter-surge', 'Action Surge',
   'Take one more action.', 5, (SELECT id FROM class WHERE slug = 'fighter'));

INSERT INTO resource (source_id, slug, name, feature_id, display_order) VALUES
  ((SELECT id FROM source WHERE slug = 'my-homebrew'), 'action-surge', 'Action Surge',
   (SELECT id FROM feature WHERE slug = 'fighter-surge'), 3);

INSERT INTO resource_max_by_level (resource_id, class_level, max_uses) VALUES
  ((SELECT id FROM resource WHERE slug = 'ki'), 1, 2),
  ((SELECT id FROM resource WHERE slug = 'ki'), 5, 3),
  ((SELECT id FROM resource WHERE slug = 'half-charge'), 5, 4);

INSERT INTO resource_max_term (resource_id, term_no, kind, amount, multiplier) VALUES
  ((SELECT id FROM resource WHERE slug = 'ki'), 1, 'constant', 2, 1);

INSERT INTO resource_recovery (resource_id, event, amount) VALUES
  ((SELECT id FROM resource WHERE slug = 'ki'), 'short_rest', NULL);
`;

function caster(
  classes: Character['classes'],
): Character {
  return {
    ...characterFixture,
    classes,
    skills: [{ skill: 'my-homebrew/skyriding', proficient: true, expertise: false }],
    tools: [{ tool: 'my-homebrew/smiths-tools', proficient: true }],
    grantPicks: [],
    asiBonuses: [],
    featureChoices: [],
    originFeats: [],
    epicBoons: [],
    invocations: [],
    grantedSpells: [],
    spells: [],
    cantrips: [],
  };
}

const ki: CharacterResource = {
  resource: 'my-homebrew/ki',
  spent: 5,
  maxOverride: null,
  shortRestGeneration: 0,
  longRestGeneration: 0,
};

function combatSave(overrides: Partial<SheetCombatSave> = {}): SheetCombatSave {
  return {
    hp: { max: 12, current: 4, temp: 3 },
    inspiration: true,
    rests: { short: 2, long: 1 },
    resources: [],
    activeEffects: [],
    concentration: null,
    combat: {
      round: 3,
      turn: 2,
      active: true,
      deathSaveSuccesses: 1,
      deathSaveFailures: 2,
    },
    conditions: [],
    uses: [],
    spellSlots: [],
    rollLog: [],
    armourClassOverride: null,
    speedOverride: null,
    ...overrides,
  };
}

const secondWind: ActiveEffect = {
  id: 0,
  spell: null,
  feature: 'my-homebrew/second-wind',
  item: null,
  name: 'Second Wind',
  durationKind: 'rounds',
  durationAmount: 10,
  remaining: 3,
  expiresOn: 'turn_end',
  concentration: false,
  note: null,
  startedRound: 1,
};

describe('sheet repository', () => {
  let port: NodeSqlitePort;

  beforeEach(async () => {
    port = new NodeSqlitePort();
    await port.open();
    await runMigrations(port, MIGRATIONS);
    await port.exec(FIXTURE_SQL);
    await port.exec(SHEET_SQL);
  });

  afterEach(async () => {
    await port.close();
  });

  it('reads the combined casting pool at the class level reached', async () => {
    // Fighter 4 has no progression; Star Priest 1 is a full caster, so the
    // caster level is 1 and the shared table is the only spellcasting pool.
    await saveCharacter(port, characterFixture);

    const sheet = await loadSheet(port, characterFixture.uuid);

    expect(sheet?.spellSlotMax).toEqual([
      { pool: 'spellcasting', level: 1, max: 2 },
    ]);
  });

  it('counts half and third progression at the rounded-down level', async () => {
    const half = caster([{ class: 'my-homebrew/half-caster', level: 5, subclass: null }]);
    await saveCharacter(port, half);
    expect((await loadSheet(port, half.uuid))?.spellSlotMax).toEqual([
      { pool: 'spellcasting', level: 1, max: 3 },
    ]);

    const third: Character = {
      ...caster([
        {
          class: 'my-homebrew/fighter',
          level: 9,
          subclass: 'my-homebrew/eldritch-knight',
        },
      ]),
      skills: [
        { skill: 'my-homebrew/skyriding', proficient: true, expertise: false },
        { skill: 'my-homebrew/stealth', proficient: true, expertise: false },
      ],
      tools: [
        { tool: 'my-homebrew/smiths-tools', proficient: true },
        { tool: 'my-homebrew/thieves-tools', proficient: true },
      ],
    };
    await saveCharacter(port, third);
    expect((await loadSheet(port, third.uuid))?.spellSlotMax).toEqual([
      { pool: 'spellcasting', level: 1, max: 4 },
      { pool: 'spellcasting', level: 2, max: 2 },
    ]);
  });

  it('keeps pact slots in their own pool and out of the caster level', async () => {
    const pactOnly = caster([
      { class: 'my-homebrew/warlock', level: 1, subclass: null },
    ]);
    await saveCharacter(port, pactOnly);
    expect((await loadSheet(port, pactOnly.uuid))?.spellSlotMax).toEqual([
      { pool: 'pact', level: 1, max: 1 },
    ]);

    // The Warlock level must not raise the caster level to 2.
    const mixed = caster([
      { class: 'my-homebrew/warlock', level: 1, subclass: null },
      { class: 'my-homebrew/star-priest', level: 1, subclass: null },
    ]);
    await saveCharacter(port, mixed);
    expect((await loadSheet(port, mixed.uuid))?.spellSlotMax).toEqual([
      { pool: 'spellcasting', level: 1, max: 2 },
      { pool: 'pact', level: 1, max: 1 },
    ]);
  });

  it('shows only the resources the character’s own classes grant', async () => {
    await saveCharacter(port, characterFixture);
    const sheet = await loadSheet(port, characterFixture.uuid);
    // Ki belongs to Star Priest; the Fighter level is below the level-5
    // feature resource, and Half Charge belongs to a class nobody has.
    expect(sheet?.resources.map((entry) => entry.ref)).toEqual(['my-homebrew/ki']);

    const half = caster([
      { class: 'my-homebrew/half-caster', level: 5, subclass: null },
    ]);
    await saveCharacter(port, half);
    const halfSheet = await loadSheet(port, half.uuid);
    expect(halfSheet?.resources.map((entry) => entry.ref)).toEqual([
      'my-homebrew/half-charge',
    ]);
    expect(halfSheet?.resources[0].level).toBe(5);
    expect(halfSheet?.resources[0].maxByLevel).toEqual([{ level: 5, max: 4 }]);
  });

  it('reports a spent resource against the pack maximum, unclamped', async () => {
    await saveCharacter(port, characterFixture);
    await saveCombatState(port, characterFixture.uuid, combatSave({ resources: [ki] }));

    const sheet = await loadSheet(port, characterFixture.uuid);
    expect(sheet?.resources).toEqual([
      {
        ref: 'my-homebrew/ki',
        name: 'Ki',
        classRef: 'my-homebrew/star-priest',
        featureRef: null,
        terms: [{ kind: 'constant', amount: 2, multiplier: 1 }],
        maxByLevel: [
          { level: 1, max: 2 },
          { level: 5, max: 3 },
        ],
        minimum: 0,
        recovery: [{ event: 'short_rest', amount: undefined }],
        manual: false,
        level: 1,
        spent: 5,
        maxOverride: null,
        shortRestGeneration: 0,
        longRestGeneration: 0,
      },
    ]);
  });

  it('reads a resource override and its rest generations', async () => {
    await saveCharacter(port, characterFixture);
    await saveCombatState(
      port,
      characterFixture.uuid,
      combatSave({
        resources: [
          {
            ...ki,
            spent: 1,
            maxOverride: 7,
            shortRestGeneration: 2,
            longRestGeneration: 1,
          },
        ],
      }),
    );

    const resource = (await loadSheet(port, characterFixture.uuid))?.resources[0];
    expect(resource?.maxOverride).toBe(7);
    expect(resource?.shortRestGeneration).toBe(2);
    expect(resource?.longRestGeneration).toBe(1);
  });

  it('reads active effects and the concentration the character holds', async () => {
    await saveCharacter(port, characterFixture);
    await saveCombatState(
      port,
      characterFixture.uuid,
      combatSave({
        activeEffects: [secondWind],
        concentration: {
          spell: 'my-homebrew/guiding-bolt',
          feature: null,
          item: null,
          name: 'Guiding Bolt',
          startedRound: 2,
          durationKind: 'rounds',
          remaining: 5,
          note: 'on the ogre',
        },
      }),
    );

    const sheet = await loadSheet(port, characterFixture.uuid);
    expect(sheet?.activeEffects).toHaveLength(1);
    expect(sheet?.activeEffects[0]).toMatchObject({
      feature: 'my-homebrew/second-wind',
      remaining: 3,
      expiresOn: 'turn_end',
      concentration: false,
    });
    expect(sheet?.concentration).toEqual({
      spell: 'my-homebrew/guiding-bolt',
      feature: null,
      item: null,
      name: 'Guiding Bolt',
      startedRound: 2,
      durationKind: 'rounds',
      remaining: 5,
      note: 'on the ogre',
    });
  });

  it('reads manual AC and speed back, with NULL meaning derived', async () => {
    await saveCharacter(port, characterFixture);
    expect((await loadSheet(port, characterFixture.uuid))?.character.rules).toMatchObject({
      armourClassOverride: null,
      speedOverride: null,
    });

    await saveCombatState(
      port,
      characterFixture.uuid,
      combatSave({ armourClassOverride: 21, speedOverride: 25 }),
    );

    expect((await loadSheet(port, characterFixture.uuid))?.character.rules).toMatchObject({
      armourClassOverride: 21,
      speedOverride: 25,
    });
  });

  it('round-trips the combat state the tracker saves', async () => {
    await saveCharacter(port, characterFixture);
    const state = combatSave({
      resources: [ki],
      activeEffects: [secondWind],
      concentration: {
        spell: null,
        feature: 'my-homebrew/second-wind',
        item: null,
        name: 'Second Wind',
        startedRound: 1,
        durationKind: 'until_rest',
        remaining: null,
        note: null,
      },
      conditions: [{ condition: 'frightened', remainingRounds: 2, severity: 1 }],
      uses: [
        {
          effect: 'my-homebrew/second-wind-heal',
          usesSpent: 1,
          shortRestGeneration: 1,
          longRestGeneration: 2,
        },
      ],
      spellSlots: [
        {
          pool: 'spellcasting',
          slotLevel: 1,
          spent: 1,
          shortRestGeneration: 0,
          longRestGeneration: 1,
        },
      ],
      rollLog: [
        {
          id: 0,
          createdAt: '',
          label: 'Attack',
          kind: 'attack',
          formula: '1d20+3',
          total: 17,
          detail: null,
          seed: null,
          sourceName: null,
        },
      ],
      armourClassOverride: 19,
      speedOverride: 20,
    });

    await saveCombatState(port, characterFixture.uuid, state);
    const sheet = await loadSheet(port, characterFixture.uuid);
    if (sheet === undefined) throw new Error('the character did not load');

    expect(sheet.character.hp).toEqual({ max: 12, current: 4, temp: 3 });
    expect(sheet.character.inspiration).toBe(true);
    expect(sheet.character.rests).toEqual({ short: 2, long: 1 });
    expect(sheet.combat).toEqual(state.combat);
    expect(sheet.conditions).toEqual(state.conditions);
    expect(sheet.uses).toEqual(state.uses);
    expect(sheet.spellSlots).toEqual(state.spellSlots);
    expect(sheet.character.rules.armourClassOverride).toBe(19);
    expect(sheet.character.rules.speedOverride).toBe(20);
    expect(sheet.resources[0].spent).toBe(5);
    expect(sheet.concentration?.name).toBe('Second Wind');
    expect(sheet.rollLog).toHaveLength(1);
    expect(sheet.rollLog[0]).toMatchObject({ label: 'Attack', total: 17 });
  });

  it('exports the state the character owns and not the encounter clock', async () => {
    await saveCharacter(port, characterFixture);
    await saveCombatState(
      port,
      characterFixture.uuid,
      combatSave({
        uses: [
          {
            effect: 'my-homebrew/second-wind-heal',
            usesSpent: 1,
            shortRestGeneration: 0,
            longRestGeneration: 0,
          },
        ],
        rollLog: [
          {
            id: 0,
            createdAt: '',
            label: 'Attack',
            kind: 'attack',
            formula: '1d20+3',
            total: 17,
            detail: null,
            seed: null,
            sourceName: null,
          },
        ],
      }),
    );

    const file = JSON.parse(await exportCharacter(port, characterFixture.uuid));

    expect(file.character.effects).toHaveLength(1);
    expect(file.character.combat).toBeUndefined();
    expect(file.character.rollLog).toBeUndefined();
  });
});
