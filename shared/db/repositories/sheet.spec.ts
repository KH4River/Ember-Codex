import { EN } from '../../i18n/en';
import { plainText, renderDisplay } from '../../i18n/messages';
import { runMigrations } from '../migrate';
import { MIGRATIONS } from '../migrations.generated';
import type { Character, CharacterRollLogEntry } from '../../models/Character';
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
import { deriveSheet } from '../../characters/derive';
import { toCombatSave } from '../../characters/sheetSave';
import { importPack } from '../../packs/importPack';
import { SRD_PACK_JSON } from '../../srd/srdPack';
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

INSERT INTO class_martial_die (class_id, class_level, die_sides) VALUES
  ((SELECT id FROM class WHERE slug = 'fighter'), 1, 6),
  ((SELECT id FROM class WHERE slug = 'fighter'), 5, 8);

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

INSERT INTO invocation (source_id, slug, name, description, min_level, repeatable) VALUES
  ((SELECT id FROM source WHERE slug = 'my-homebrew'), 'eldritch-mind-test',
   'Eldritch Mind (test)', 'A test invocation that carries a speed effect.', 1, 0);

INSERT INTO effect (source_id, slug, name, base_value) VALUES
  ((SELECT id FROM source WHERE slug = 'my-homebrew'), 'eldritch-mind-focus',
   'Eldritch Mind (focus)', 0);

INSERT INTO effect_speed (effect_id, kind, speed_delta) VALUES
  ((SELECT id FROM effect WHERE slug = 'eldritch-mind-focus'), 'walk', 5);

INSERT INTO effect_roll_modifier (effect_id, scope_id, kind, amount) VALUES
  ((SELECT id FROM effect WHERE slug = 'eldritch-mind-focus'),
   (SELECT id FROM roll_scope WHERE code = 'save'), 'advantage', 0);

INSERT INTO invocation_effect (invocation_id, effect_id) VALUES
  ((SELECT id FROM invocation WHERE slug = 'eldritch-mind-test'),
   (SELECT id FROM effect WHERE slug = 'eldritch-mind-focus'));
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
    experiencePoints: 0,
    inspiration: true,
    rests: { short: 2, long: 1 },
    items: [],
    goldCp: 250,
    coins: { pp: 0, gp: 2, ep: 1, sp: 0, cp: 0 },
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
    actionUses: [],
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
  effect: null,
  name: 'Second Wind',
  durationKind: 'rounds',
  durationAmount: 10,
  remaining: 3,
  expiresOn: 'turn_end',
  concentration: false,
  note: null,
  startedRound: 1,
};

function logRow(
  overrides: Partial<CharacterRollLogEntry> = {},
): CharacterRollLogEntry {
  return {
    id: 0,
    createdAt: '',
    label: 'Attack',
    messageKey: null,
    values: null,
    kind: 'attack',
    formula: '1d20+3',
    total: 17,
    detail: null,
    detailKey: null,
    seed: null,
    sourceName: null,
    ...overrides,
  };
}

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

  it('stores the coins with the rest of the sheet', async () => {
    await saveCharacter(port, characterFixture);
    await saveCombatState(port, characterFixture.uuid, combatSave());
    const sheet = await loadSheet(port, characterFixture.uuid);
    expect(sheet?.character.goldCp).toBe(250);
    expect(sheet?.character.coins).toEqual({ pp: 0, gp: 2, ep: 1, sp: 0, cp: 0 });
  });

  it('stores the experience total, or none for milestone levelling', async () => {
    await saveCharacter(port, characterFixture);
    await saveCombatState(port, characterFixture.uuid, combatSave({ experiencePoints: 450 }));
    expect((await loadSheet(port, characterFixture.uuid))?.character.experiencePoints).toBe(450);

    await saveCombatState(port, characterFixture.uuid, combatSave({ experiencePoints: null }));
    expect((await loadSheet(port, characterFixture.uuid))?.character.experiencePoints).toBeNull();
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

  it('offers a damage type only on the spells that name it as a choice', async () => {
    await port.exec(
      `INSERT INTO spell_damage_type (spell_id, damage_type_id, selection, delivery)
         VALUES ((SELECT id FROM spell WHERE slug = 'guiding-bolt'),
                 (SELECT id FROM damage_type WHERE slug = 'radiant'), 'choice', 'cast')`,
    );
    await saveCharacter(port, characterFixture);

    const sheet = await loadSheet(port, characterFixture.uuid);
    const choicesFor = (ref: string) =>
      sheet?.spells.find((spell) => spell.ref === ref)?.damageTypeChoices;

    expect(choicesFor('my-homebrew/guiding-bolt')).toEqual(['radiant']);
    expect(choicesFor('my-homebrew/word-of-light')).toEqual([]);
  });

  it('rounds half progression up and third progression down', async () => {
    const half = caster([{ class: 'my-homebrew/half-caster', level: 5, subclass: null }]);
    await saveCharacter(port, half);
    expect((await loadSheet(port, half.uuid))?.spellSlotMax).toEqual([
      { pool: 'spellcasting', level: 1, max: 4 },
      { pool: 'spellcasting', level: 2, max: 2 },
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

  it('keeps the long rests a spent resource still waits for', async () => {
    await saveCharacter(port, characterFixture);
    await saveCombatState(
      port,
      characterFixture.uuid,
      combatSave({ resources: [{ ...ki, restsLeft: 2 }] }),
    );

    const sheet = await loadSheet(port, characterFixture.uuid);

    expect(sheet?.resources[0].restsLeft).toBe(2);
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

  it('reads the feature text the character reaches, with its owner', async () => {
    await saveCharacter(port, characterFixture);

    const features = (await loadSheet(port, characterFixture.uuid))?.features ?? [];

    expect(features.find((feature) => feature.ref === 'my-homebrew/second-wind')).toEqual({
      ref: 'my-homebrew/second-wind',
      name: 'Second Wind',
      description: 'You have a limited well of stamina you can draw on.',
      ownerKind: 'class',
      owner: 'my-homebrew/fighter',
      ownerName: 'Fighter',
      level: 1,
    });
    expect(
      features.find((feature) => feature.ref === 'my-homebrew/improved-critical')?.ownerKind,
    ).toBe('subclass');
    expect(features.find((feature) => feature.ref === 'my-homebrew/trance')?.ownerKind).toBe(
      'variant',
    );
    expect(features.find((feature) => feature.ref === 'my-homebrew/roadwise')?.ownerKind).toBe(
      'background',
    );
    expect(
      features.find((feature) => feature.ref === 'my-homebrew/elf-darkvision')?.level,
    ).toBeNull();
  });

  describe('a feature the chosen subclass expands', () => {
    it('keeps the expanded feature and names it on the expanding one', async () => {
      await port.run(
        `INSERT INTO feature (source_id, slug, name, description, level, subclass_id, expands_feature_id)
         VALUES ((SELECT id FROM source WHERE slug = 'my-homebrew'), 'heroic-stand', 'Heroic Stand',
                 'Stand fast.', 2, (SELECT id FROM subclass WHERE slug = 'champion'),
                 (SELECT id FROM feature WHERE slug = 'second-wind'))`,
      );
      await saveCharacter(port, characterFixture);

      const sheet = await loadSheet(port, characterFixture.uuid);
      const features = sheet?.features ?? [];

      expect(features.map((feature) => feature.ref)).toContain('my-homebrew/second-wind');
      const expanding = features.find((feature) => feature.ref === 'my-homebrew/heroic-stand');
      expect(expanding?.expands).toEqual({ ref: 'my-homebrew/second-wind', name: 'Second Wind' });
    });
  });

  describe('a feature the character has not reached that a subclass feature expands', () => {
    it('does not name the expanded feature yet', async () => {
      await port.run(
        `INSERT INTO feature (source_id, slug, name, description, level, class_id)
         VALUES ((SELECT id FROM source WHERE slug = 'my-homebrew'), 'late-style', 'Late Style', 'x', 9,
                 (SELECT id FROM class WHERE slug = 'fighter'))`,
      );
      await port.run(
        `INSERT INTO feature (source_id, slug, name, description, level, subclass_id, expands_feature_id)
         VALUES ((SELECT id FROM source WHERE slug = 'my-homebrew'), 'early-stand', 'Early Stand',
                 'x', 2, (SELECT id FROM subclass WHERE slug = 'champion'),
                 (SELECT id FROM feature WHERE slug = 'late-style'))`,
      );
      await saveCharacter(port, characterFixture);

      const sheet = await loadSheet(port, characterFixture.uuid);
      const early = (sheet?.features ?? []).find((feature) => feature.ref === 'my-homebrew/early-stand');

      expect(early).toBeDefined();
      expect(early?.expands).toBeUndefined();
    });
  });

  describe('a feature the chosen subclass replaces', () => {
    const replaceSecondWindAt = async (level: number): Promise<void> => {
      await port.run(
        `INSERT INTO feature (source_id, slug, name, description, level, subclass_id, replaces_feature_id)
         VALUES ((SELECT id FROM source WHERE slug = 'my-homebrew'), 'heroic-stand', 'Heroic Stand',
                 'Stand fast.', ?, (SELECT id FROM subclass WHERE slug = 'champion'),
                 (SELECT id FROM feature WHERE slug = 'second-wind'))`,
        [level],
      );
    };

    const featureRefs = async (character: Character): Promise<string[]> => {
      await saveCharacter(port, character);
      const sheet = await loadSheet(port, character.uuid);
      return (sheet?.features ?? []).map((feature) => feature.ref);
    };

    it('leaves it out once the replacing feature is reached', async () => {
      await replaceSecondWindAt(2);

      const refs = await featureRefs(characterFixture);

      expect(refs).toContain('my-homebrew/heroic-stand');
      expect(refs).not.toContain('my-homebrew/second-wind');
    });

    it('keeps it while the class level has not reached the replacing feature', async () => {
      await replaceSecondWindAt(5);

      const refs = await featureRefs(characterFixture);

      expect(refs).toContain('my-homebrew/second-wind');
      expect(refs).not.toContain('my-homebrew/heroic-stand');
    });

    it('keeps it for a character who has not chosen the subclass', async () => {
      await replaceSecondWindAt(2);
      const classes = [
        { class: 'my-homebrew/fighter', level: 4, subclass: null },
        { class: 'my-homebrew/star-priest', level: 1, subclass: null },
      ];

      const refs = await featureRefs({ ...characterFixture, classes });

      expect(refs).toContain('my-homebrew/second-wind');
    });
  });

  it('reads armour and weapon training from the classes and the owned features', async () => {
    await saveCharacter(port, characterFixture);

    const training = (await loadSheet(port, characterFixture.uuid))?.training;

    expect(training?.armourTypes.sort()).toEqual(['heavy', 'light', 'medium', 'shield']);
    expect(training?.weaponCategories.sort()).toEqual(['martial_melee', 'simple_melee']);
    expect(training?.tools).toEqual([
      { ref: 'my-homebrew/smiths-tools', name: "Smith's Tools", ability: null },
      { ref: 'my-homebrew/thieves-tools', name: "Thieves' Tools", ability: null },
    ]);
    expect(training?.languages).toEqual([
      { ref: 'my-homebrew/old-tongue', name: 'Old Tongue' },
    ]);
  });

  it('reads the ability a trained tool uses', async () => {
    await saveCharacter(port, characterFixture);
    await port.exec(
      `UPDATE tool SET ability_id = (SELECT id FROM ability WHERE code = 'DEX')
        WHERE slug = 'thieves-tools'`,
    );

    const training = (await loadSheet(port, characterFixture.uuid))?.training;

    expect(training?.tools.map((tool) => tool.ability)).toEqual([null, 'DEX']);
  });

  describe('an owned effect that raises the hit point maximum for each level', () => {
    const raiseMaxFromSecondWind = async (): Promise<void> => {
      await saveCharacter(port, characterFixture);
      await port.exec(
        `INSERT INTO effect (source_id, slug, name)
         VALUES ((SELECT id FROM source WHERE slug = 'my-homebrew'), 'toughness', 'Toughness')`,
      );
      await port.exec(
        `INSERT INTO effect_hp_max (effect_id, per_level)
         VALUES ((SELECT id FROM effect WHERE slug = 'toughness'), 1)`,
      );
      await port.exec(
        `INSERT INTO feature_effect (feature_id, effect_id)
         VALUES ((SELECT id FROM feature WHERE slug = 'second-wind'),
                 (SELECT id FROM effect WHERE slug = 'toughness'))`,
      );
    };

    it('adds the bonus to the maximum and to the current points, once', async () => {
      await raiseMaxFromSecondWind();

      const first = await loadSheet(port, characterFixture.uuid);
      expect(first?.character.hp).toEqual({ max: 14, current: 11, temp: 2, maxBonus: 4 });

      await saveCombatState(port, characterFixture.uuid, toCombatSave(first!));
      const second = await loadSheet(port, characterFixture.uuid);
      expect(second?.character.hp).toEqual({ max: 14, current: 11, temp: 2, maxBonus: 4 });
    });

    it('takes the bonus back when the effect is no longer owned', async () => {
      await raiseMaxFromSecondWind();
      const raised = await loadSheet(port, characterFixture.uuid);
      await saveCombatState(port, characterFixture.uuid, toCombatSave(raised!));

      await port.exec('DELETE FROM feature_effect');
      const lowered = await loadSheet(port, characterFixture.uuid);

      expect(lowered?.character.hp).toEqual({ max: 10, current: 7, temp: 2 });
    });
  });

  describe('a class that trains a category only for weapons with a property', () => {
    const limitFighterToLight = async (): Promise<void> => {
      await saveCharacter(port, characterFixture);
      await port.exec(
        `INSERT INTO class_mastery_property_requirement (class_id, category_id, property_id)
         SELECT c.id, wc.id, wp.id
           FROM class c, weapon_category wc, weapon_property wp
          WHERE c.slug = 'fighter' AND wc.code = 'martial_melee' AND wp.code = 'light'`,
      );
    };

    it('keeps the category out of the full training and lists its limit', async () => {
      await limitFighterToLight();

      const training = (await loadSheet(port, characterFixture.uuid))?.training;

      expect(training?.weaponCategories).toEqual(['simple_melee']);
      expect(training?.weaponLimits).toEqual([
        { category: 'martial_melee', properties: ['light'] },
      ]);
    });

    it('drops the limit once another class trains the category in full', async () => {
      await limitFighterToLight();
      await port.exec(
        `INSERT INTO class_weapon_category (class_id, category_id)
         SELECT c.id, wc.id FROM class c, weapon_category wc
          WHERE c.slug = 'star-priest' AND wc.code = 'martial_melee'`,
      );

      const training = (await loadSheet(port, characterFixture.uuid))?.training;

      expect(training?.weaponCategories.sort()).toEqual(['martial_melee', 'simple_melee']);
      expect(training?.weaponLimits).toEqual([]);
    });
  });

  it('derives a weapon attack and the class attack count from the tables', async () => {
    await port.exec(
      `INSERT INTO class_attack_count (class_id, class_level, attacks)
       VALUES ((SELECT id FROM class WHERE slug = 'fighter'), 5, 2)`,
    );
    const fighter: Character = {
      ...characterFixture,
      classes: [
        { class: 'my-homebrew/fighter', level: 5, subclass: 'my-homebrew/champion' },
        { class: 'my-homebrew/star-priest', level: 1, subclass: null },
      ],
    };
    await saveCharacter(port, fighter);

    const sheet = await loadSheet(port, fighter.uuid);
    const longsword = sheet?.actions.find(
      (entry) => entry.ref === 'weapon:my-homebrew/longsword',
    );

    expect(longsword).toMatchObject({ source: 'weapon', group: 'attack', attacks: 2 });
    expect(longsword?.steps).toHaveLength(2);
    expect(longsword?.steps[0]).toMatchObject({
      ability: 'STR',
      proficiency: 'weapon',
      bonus: 1,
      damage: [{ dice: '1d8', type: 'slashing' }],
      damageBonus: 4,
    });
    expect(
      longsword?.note === null || longsword?.note === undefined
        ? ''
        : renderDisplay(EN, longsword.note),
    ).toContain('Sap');
    expect(sheet?.actions.map((entry) => entry.ref)).toContain('core/unarmed-strike');
  });

  it('reads a reaction’s mitigation and its reroll', async () => {
    await saveCharacter(port, characterFixture);

    const sheet = await loadSheet(port, characterFixture.uuid);
    const dodge = sheet?.actions.find(
      (entry) => entry.ref === 'my-homebrew/uncanny-dodge',
    );
    const indomitable = sheet?.actions.find(
      (entry) => entry.ref === 'my-homebrew/indomitable',
    );

    expect(dodge).toMatchObject({
      activation: 'reaction',
      mitigation: {
        trigger: 'hit',
        operation: 'half',
        dice: null,
        ability: null,
        classRef: null,
        multiplier: 1,
      },
      reroll: null,
    });
    expect(indomitable).toMatchObject({
      activation: 'reaction',
      oncePer: 'long_rest',
      mitigation: null,
      reroll: {
        trigger: 'save_failed',
        bonusKind: 'class_level',
        amount: null,
        ability: null,
        classRef: 'my-homebrew/fighter',
      },
    });
  });

  it('reads an action override and the extra action an effect grants', async () => {
    await saveCharacter(port, characterFixture);

    const sheet = await loadSheet(port, characterFixture.uuid);
    const effect = sheet?.effects.find(
      (entry) => entry.ref === 'my-homebrew/second-wind-heal',
    );

    expect(effect?.actionOverrides).toEqual([
      { action: 'dash', activation: 'bonus_action' },
    ]);
    expect(effect?.extraActions).toBe(1);
  });

  it('reads a spell’s attack, damage and scaling rows', async () => {
    await port.exec(`
      INSERT INTO spell_attack (spell_id, ability_id, bonus)
        VALUES ((SELECT id FROM spell WHERE slug = 'guiding-bolt'),
                (SELECT id FROM ability WHERE code = 'WIS'), 0);
      INSERT INTO spell_damage (spell_id, damage_no, dice, damage_type_id)
        VALUES ((SELECT id FROM spell WHERE slug = 'guiding-bolt'), 1, '4d6',
                (SELECT id FROM damage_type WHERE slug = 'radiant'));
      INSERT INTO spell_scaling (spell_id, level, damage_no, dice, damage_type_id)
        VALUES ((SELECT id FROM spell WHERE slug = 'guiding-bolt'), 2, 1, '5d6',
                (SELECT id FROM damage_type WHERE slug = 'radiant'));
    `);
    await saveCharacter(port, characterFixture);

    const spells = (await loadSheet(port, characterFixture.uuid))?.spells ?? [];
    const guiding = spells.find(
      (spell) => spell.ref === 'my-homebrew/guiding-bolt' && !spell.granted,
    );

    expect(guiding?.attack).toEqual({ ability: 'WIS', bonus: 0 });
    expect(guiding?.damage).toEqual([{ dice: '4d6', type: 'radiant' }]);
    expect(guiding?.scaling).toEqual([
      { level: 2, damage: [{ dice: '5d6', type: 'radiant' }], heal: null, note: null },
    ]);
  });

  it('derives a cast action for a spell the character holds', async () => {
    await saveCharacter(port, characterFixture);

    const sheet = await loadSheet(port, characterFixture.uuid);
    const guiding = sheet?.actions.find(
      (entry) => entry.source === 'spell' && plainText(entry.name) === 'Guiding Bolt',
    );

    expect(guiding).toMatchObject({ group: 'magic', slotLevel: 1 });
    expect(guiding?.costs[0]).toMatchObject({ kind: 'spell_slot', pool: 'spellcasting' });
  });

  it('replaces the carried item rows the sheet edits', async () => {
    await saveCharacter(port, characterFixture);

    await saveCombatState(
      port,
      characterFixture.uuid,
      combatSave({
        items: [
          { item: 'my-homebrew/longsword', quantity: 2, equipped: false, attuned: true },
        ],
      }),
    );

    const sheet = await loadSheet(port, characterFixture.uuid);
    expect(sheet?.character.items).toEqual([
      { item: 'my-homebrew/longsword', quantity: 2, equipped: false, attuned: true },
    ]);
    expect(sheet?.items.find((item) => item.ref === 'my-homebrew/longsword')?.weight).toBe(
      3,
    );
    expect(sheet?.items.find((item) => item.ref === 'my-homebrew/longsword')).toMatchObject({
      costCp: 1500,
      requiresAttunement: false,
      isMagicalItem: false,
      hasEffects: false,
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

  it('reads the spells the character holds, with the source that granted them', async () => {
    await saveCharacter(port, characterFixture);

    const spells = (await loadSheet(port, characterFixture.uuid))?.spells ?? [];

    expect(spells.find((spell) => spell.ref === 'my-homebrew/guiding-bolt')).toMatchObject({
      level: 1,
      school: 'evocation',
      castingTime: '1 action',
      range: '120 feet',
      durationRounds: 1,
      components: 'V, S',
      classRef: 'my-homebrew/star-priest',
      prepared: true,
      inSpellbook: true,
      granted: false,
    });
    expect(
      spells.find((spell) => spell.ref === 'my-homebrew/word-of-light' && !spell.granted),
    ).toMatchObject({ level: 0, classRef: 'my-homebrew/star-priest', prepared: false });
    expect(
      spells.find((spell) => spell.ref === 'my-homebrew/word-of-light' && spell.granted),
    ).toMatchObject({ classRef: null, prepared: false, inSpellbook: false });
  });

  it('does not show a spell the character does not hold', async () => {
    await saveCharacter(port, characterFixture);

    const spells = (await loadSheet(port, characterFixture.uuid))?.spells ?? [];

    expect(spells.map((spell) => spell.ref)).not.toContain('my-homebrew/starfall');
  });

  it('derives the spell a subclass feature grants at its class level', async () => {
    await port.exec(
      `INSERT INTO granted_spell (feature_id, spell_id, grant_level, replaceable)
         VALUES ((SELECT id FROM feature WHERE slug = 'improved-critical'),
                 (SELECT id FROM spell WHERE slug = 'fireball'), 3, 0)`,
    );
    await saveCharacter(port, characterFixture);

    const spells = (await loadSheet(port, characterFixture.uuid))?.spells ?? [];

    expect(spells.find((spell) => spell.ref === 'srd-lite/fireball')).toMatchObject({
      classRef: 'my-homebrew/fighter',
      prepared: false,
      inSpellbook: false,
      granted: true,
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
      rollLog: [logRow()],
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
    // The sheet can name a condition and explain it from the same load.
    expect(
      sheet.conditionContent.find((entry) => entry.ref === 'frightened')?.description,
    ).toContain('disadvantage');
    expect(sheet.uses).toEqual(state.uses);
    expect(sheet.spellSlots).toEqual(state.spellSlots);
    expect(sheet.character.rules.armourClassOverride).toBe(19);
    expect(sheet.character.rules.speedOverride).toBe(20);
    expect(sheet.resources[0].spent).toBe(5);
    expect(sheet.concentration?.name).toBe('Second Wind');
    expect(sheet.rollLog).toHaveLength(1);
    expect(sheet.rollLog[0]).toMatchObject({ label: 'Attack', total: 17 });
  });

  it('names an effect by its content row, and a manual one by its own text', async () => {
    await saveCharacter(port, characterFixture);
    const manual: ActiveEffect = {
      id: 0,
      spell: null,
      feature: null,
      item: null,
      effect: null,
      name: 'Rage',
      durationKind: 'manual',
      durationAmount: null,
      remaining: null,
      expiresOn: 'turn_end',
      concentration: false,
      note: null,
      startedRound: 0,
    };
    await saveCombatState(
      port,
      characterFixture.uuid,
      combatSave({ activeEffects: [{ ...secondWind, name: 'Second Wind (old wording)' }, manual] }),
    );

    // A pack rewritten in another language renames its rows; the effect the
    // player already started follows the content, not its stored words.
    await port.run(
      `UPDATE feature SET name = 'Second Wind (new wording)' WHERE slug = 'second-wind'`,
    );
    const sheet = await loadSheet(port, characterFixture.uuid);

    expect(sheet?.activeEffects.map((effect) => effect.name)).toEqual([
      'Second Wind (new wording)',
      'Rage',
    ]);
  });

  it('reads the effect an active row names, and keeps the row when the content goes', async () => {
    await saveCharacter(port, characterFixture);
    await port.run(
      `INSERT INTO effect (source_id, slug, name, base_value)
       VALUES ((SELECT id FROM source WHERE slug = 'my-homebrew'), 'rage', 'Rage', 0)`,
    );
    const rage: ActiveEffect = {
      ...secondWind,
      feature: null,
      effect: 'my-homebrew/rage',
      name: 'Rage',
    };
    await saveCombatState(port, characterFixture.uuid, combatSave({ activeEffects: [rage] }));

    const started = await loadSheet(port, characterFixture.uuid);
    expect(started?.activeEffects[0].effect).toBe('my-homebrew/rage');

    await port.run(`DELETE FROM effect WHERE slug = 'rage'`);
    const afterRemoval = await loadSheet(port, characterFixture.uuid);
    expect(afterRemoval?.activeEffects).toHaveLength(1);
    expect(afterRemoval?.activeEffects[0].effect).toBeNull();
  });

  it('reads a keyed log row as a message and a legacy row as its own words', async () => {
    await saveCharacter(port, characterFixture);
    await saveCombatState(
      port,
      characterFixture.uuid,
      combatSave({
        rollLog: [
          logRow({
            label: 'Damage: 3',
            kind: 'other',
            messageKey: 'sheet.log.damage',
            values: { amount: 3 },
          }),
          logRow({ label: 'Ember Bolt attack' }),
        ],
      }),
    );

    const log = (await loadSheet(port, characterFixture.uuid))?.rollLog ?? [];

    expect(log.map((row) => row.messageKey)).toEqual(['sheet.log.damage', null]);
    expect(log[0].values).toEqual({ amount: 3 });
    expect(log[1].values).toBeNull();
    expect(log[1].label).toBe('Ember Bolt attack');
  });

  it('drops roll-log rows older than five hours', async () => {
    await saveCharacter(port, characterFixture);
    await saveCombatState(
      port,
      characterFixture.uuid,
      combatSave({ rollLog: [logRow({ label: 'Fresh attack' })] }),
    );
    const character = await port.get<{ id: number }>(
      'SELECT id FROM player_character WHERE uuid = ?',
      [characterFixture.uuid],
    );
    if (character === undefined) throw new Error('the character did not save');
    await port.run(
      `INSERT INTO character_roll_log (character_id, created_at, label, kind)
       VALUES (?, strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-6 hours'), 'Old attack', 'attack')`,
      [character.id],
    );

    const log = (await loadSheet(port, characterFixture.uuid))?.rollLog ?? [];

    expect(log.map((row) => row.label)).toEqual(['Fresh attack']);
  });

  it('keeps the original time when a log row is saved again', async () => {
    await saveCharacter(port, characterFixture);
    await saveCombatState(
      port,
      characterFixture.uuid,
      combatSave({ rollLog: [logRow({ label: 'Attack' })] }),
    );
    const first = (await loadSheet(port, characterFixture.uuid))?.rollLog ?? [];
    await port.run(
      `UPDATE character_roll_log
          SET created_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-4 hours')`,
    );
    const fourHoursOld = (await loadSheet(port, characterFixture.uuid))?.rollLog ?? [];

    await saveCombatState(
      port,
      characterFixture.uuid,
      combatSave({ rollLog: fourHoursOld }),
    );
    const savedAgain = (await loadSheet(port, characterFixture.uuid))?.rollLog ?? [];

    expect(first).toHaveLength(1);
    expect(savedAgain[0]?.createdAt).toBe(fourHoursOld[0]?.createdAt);
  });

  it('clears the roll log when the saved state carries none', async () => {
    await saveCharacter(port, characterFixture);
    await saveCombatState(
      port,
      characterFixture.uuid,
      combatSave({ rollLog: [logRow({ label: 'Attack' })] }),
    );
    expect((await loadSheet(port, characterFixture.uuid))?.rollLog).toHaveLength(1);

    await saveCombatState(port, characterFixture.uuid, combatSave({ rollLog: [] }));

    expect((await loadSheet(port, characterFixture.uuid))?.rollLog).toEqual([]);
  });

  it('reads an invocation effect only when the invocation was picked', async () => {
    const unpicked: Character = { ...characterFixture, invocations: [] };
    await saveCharacter(port, unpicked);
    const before = await loadSheet(port, unpicked.uuid);
    expect(before?.effects.map((effect) => effect.ref)).not.toContain(
      'my-homebrew/eldritch-mind-focus',
    );

    const picked: Character = {
      ...characterFixture,
      invocations: ['my-homebrew/eldritch-mind-test'],
    };
    await saveCharacter(port, picked);
    const sheet = await loadSheet(port, picked.uuid);
    const effect = sheet?.effects.find(
      (entry) => entry.ref === 'my-homebrew/eldritch-mind-focus',
    );

    expect(effect).toMatchObject({
      source: 'my-homebrew/eldritch-mind-test',
      name: 'Eldritch Mind (focus)',
      speeds: [{ kind: 'walk', delta: 5 }],
    });
    expect(effect?.rollModifiers).toContainEqual({
      id: expect.any(Number),
      scope: 'save',
      ability: null,
      kind: 'advantage',
      amount: 0,
      dice: null,
      damageType: null,
      trigger: null,
      basis: null,
      multiplier: { numerator: 1, denominator: 1 },
      when: null,
      limit: 'none',
    });
    expect(effect?.requiresActive).toBe(false);
  });

  it('reads a spell effect as cast-only content with its AC shape', async () => {
    await saveCharacter(port, characterFixture);
    await port.run(
      `INSERT INTO effect (source_id, slug, name, base_value)
       VALUES ((SELECT id FROM source WHERE slug = 'my-homebrew'), 'guiding-ward', 'Guiding Ward', 0)`,
    );
    await port.run(
      `INSERT INTO effect_armour_class
         (effect_id, kind, base_ac, requires_no_armour, requires_no_shield)
       VALUES ((SELECT id FROM effect WHERE slug = 'guiding-ward'), 'formula', 13, 1, 1)`,
    );
    await port.run(
      `INSERT INTO effect_armour_class_ability (effect_id, ability_id)
       VALUES ((SELECT id FROM effect WHERE slug = 'guiding-ward'),
               (SELECT id FROM ability WHERE code = 'DEX'))`,
    );
    await port.run(
      `INSERT INTO spell_effect (spell_id, effect_id)
       VALUES ((SELECT id FROM spell WHERE slug = 'guiding-bolt'),
               (SELECT id FROM effect WHERE slug = 'guiding-ward'))`,
    );

    const sheet = await loadSheet(port, characterFixture.uuid);
    const effect = sheet?.effects.find((entry) => entry.ref === 'my-homebrew/guiding-ward');

    expect(effect?.requiresActive).toBe(true);
    expect(effect?.armourClass).toEqual({
      kind: 'formula',
      base: 13,
      abilities: ['DEX'],
      requiresNoArmour: true,
      requiresNoShield: true,
      requiresNoHeavyArmour: false,
    });
  });

  it('reads the martial die a class grants at the reached level', async () => {
    await saveCharacter(port, characterFixture);
    const sheet = await loadSheet(port, characterFixture.uuid);

    // The Fighter is level 4: the die at level 1, not the level-5 row.
    expect(sheet?.classes.find((entry) => entry.ref === 'my-homebrew/fighter')?.martialDie).toBe(6);
  });

  it('reads a timed resistance and a granted saving throw', async () => {
    await saveCharacter(port, characterFixture);
    await port.run(
      `INSERT INTO effect (source_id, slug, name, base_value)
       VALUES ((SELECT id FROM source WHERE slug = 'my-homebrew'), 'defense-test', 'Defense Test', 0)`,
    );
    const effectRow = await port.get<{ id: number }>(
      `SELECT id FROM effect WHERE slug = 'defense-test'`,
    );
    if (effectRow === undefined) throw new Error('the effect did not save');
    await port.run(
      `INSERT INTO effect_damage_modifier (effect_id, damage_type_id, relation)
       VALUES (?, (SELECT id FROM damage_type WHERE slug = 'fire'), 'resistant')`,
      [effectRow.id],
    );
    await port.run(
      `INSERT INTO effect_save_proficiency (effect_id, ability_id)
       VALUES (?, (SELECT id FROM ability WHERE code = 'WIS'))`,
      [effectRow.id],
    );
    await port.run(
      `INSERT INTO feature_effect (feature_id, effect_id)
       VALUES ((SELECT id FROM feature WHERE slug = 'improved-critical'), ?)`,
      [effectRow.id],
    );

    const sheet = await loadSheet(port, characterFixture.uuid);
    const effect = sheet?.effects.find((entry) => entry.ref === 'my-homebrew/defense-test');

    expect(effect?.damageModifiers).toEqual([{ damageType: 'fire', relation: 'resistant' }]);
    expect(effect?.saveProficiencies).toEqual(['WIS']);
    expect(
      sheet === undefined
        ? false
        : deriveSheet(sheet).saves.find((save) => save.ability === 'WIS')?.proficient,
    ).toBe(true);
  });

  it('reads a value at the owner class level, not the character level', async () => {
    await saveCharacter(port, characterFixture);
    await port.run(
      `INSERT INTO effect (source_id, slug, name, base_value)
       VALUES ((SELECT id FROM source WHERE slug = 'my-homebrew'), 'level-scaling', 'Level Scaling', 0)`,
    );
    const effectRow = await port.get<{ id: number }>(
      `SELECT id FROM effect WHERE slug = 'level-scaling'`,
    );
    if (effectRow === undefined) throw new Error('the effect did not save');
    await port.run(
      `INSERT INTO effect_speed (effect_id, kind, speed_delta) VALUES (?, 'walk', 0)`,
      [effectRow.id],
    );
    await port.run(
      `INSERT INTO effect_speed_by_level (effect_id, owner_level, speed_delta)
       VALUES (?, 2, 10), (?, 6, 15)`,
      [effectRow.id, effectRow.id],
    );
    await port.run(
      `INSERT INTO effect_roll_modifier (effect_id, scope_id, kind, amount)
       VALUES (?, (SELECT id FROM roll_scope WHERE code = 'weapon_damage'), 'flat', 0)`,
      [effectRow.id],
    );
    const modifier = await port.get<{ id: number }>(
      `SELECT id FROM effect_roll_modifier WHERE effect_id = ?`,
      [effectRow.id],
    );
    if (modifier === undefined) throw new Error('the modifier did not save');
    await port.run(
      `INSERT INTO effect_roll_modifier_by_level (modifier_id, owner_level, amount)
       VALUES (?, 1, 2), (?, 9, 3)`,
      [modifier.id, modifier.id],
    );
    await port.run(
      `INSERT INTO feature_effect (feature_id, effect_id)
       VALUES ((SELECT id FROM feature WHERE slug = 'improved-critical'), ?)`,
      [effectRow.id],
    );

    const sheet = await loadSheet(port, characterFixture.uuid);
    const effect = sheet?.effects.find((entry) => entry.ref === 'my-homebrew/level-scaling');

    // The Fighter is level 4: the level-2 speed row and the level-1 damage row.
    expect(effect?.speeds.find((entry) => entry.kind === 'walk')?.delta).toBe(10);
    expect(effect?.rollModifiers.find((roll) => roll.kind === 'flat')?.amount).toBe(2);
  });

  it('reads a conditional fraction and its ability basis', async () => {
    await saveCharacter(port, characterFixture);
    await port.run(
      `INSERT INTO effect (source_id, slug, name, base_value)
       VALUES ((SELECT id FROM source WHERE slug = 'my-homebrew'), 'jack-test', 'Jack of All Trades', 0)`,
    );
    await port.run(
      `INSERT INTO effect_roll_modifier
         (effect_id, scope_id, kind, multiplier_num, multiplier_den, when_kind)
       VALUES ((SELECT id FROM effect WHERE slug = 'jack-test'),
               (SELECT id FROM roll_scope WHERE code = 'ability_check'),
               'proficiency', 1, 2, 'not_proficient')`,
    );
    await port.run(
      `INSERT INTO effect_roll_modifier
         (effect_id, scope_id, kind, basis_id, multiplier_num, multiplier_den)
       VALUES ((SELECT id FROM effect WHERE slug = 'jack-test'),
               (SELECT id FROM roll_scope WHERE code = 'ability_check'),
               'ability', (SELECT id FROM ability WHERE code = 'STR'), 1, 2)`,
    );
    await port.run(
      `INSERT INTO feature_effect (feature_id, effect_id)
       VALUES ((SELECT id FROM feature WHERE slug = 'improved-critical'),
               (SELECT id FROM effect WHERE slug = 'jack-test'))`,
    );

    const sheet = await loadSheet(port, characterFixture.uuid);
    const effect = sheet?.effects.find((entry) => entry.ref === 'my-homebrew/jack-test');
    const rolls = effect?.rollModifiers ?? [];

    expect(rolls.find((roll) => roll.kind === 'proficiency')).toMatchObject({
      multiplier: { numerator: 1, denominator: 2 },
      when: { kind: 'not_proficient' },
    });
    expect(rolls.find((roll) => roll.kind === 'ability')).toMatchObject({
      basis: 'STR',
      multiplier: { numerator: 1, denominator: 2 },
      when: null,
    });
    expect(effect?.requiresActive).toBe(false);
  });

  it('reads an item effect only while the item is equipped', async () => {
    const equipped: Character = {
      ...characterFixture,
      uuid: '8b1f0000-0000-4000-8000-0000000000e1',
      items: [{ item: 'my-homebrew/ember-dagger', quantity: 1, equipped: true, attuned: false }],
    };
    await saveCharacter(port, equipped);
    const withEffect = await loadSheet(port, equipped.uuid);
    expect(withEffect?.effects.map((effect) => effect.ref)).toContain(
      'my-homebrew/dagger-warmth',
    );
    expect(withEffect?.items.find((item) => item.ref === 'my-homebrew/ember-dagger')).toMatchObject({
      costCp: 500,
      description: 'A blade that never cools.',
      requiresAttunement: true,
      isMagicalItem: true,
      hasEffects: true,
    });

    const unequipped: Character = {
      ...equipped,
      items: [{ item: 'my-homebrew/ember-dagger', quantity: 1, equipped: false, attuned: false }],
    };
    await saveCharacter(port, unequipped);
    const withoutEffect = await loadSheet(port, unequipped.uuid);
    expect(withoutEffect?.effects.map((effect) => effect.ref)).not.toContain(
      'my-homebrew/dagger-warmth',
    );
  });

  it('reads the SRD Wood Elf speed effect and applies it to the sheet speed', async () => {
    await importPack(port, JSON.parse(SRD_PACK_JSON));
    const woodElf: Character = {
      ...characterFixture,
      uuid: '8b1f0000-0000-4000-8000-0000000000e2',
      species: 'srd-5.2.1/elf',
      variant: 'srd-5.2.1/elven-lineage-wood-elf',
    };
    await saveCharacter(port, woodElf);

    const sheet = await loadSheet(port, woodElf.uuid);
    if (sheet === undefined) throw new Error('the wood elf did not load');

    expect(sheet.speed).toBe(30);
    expect(sheet.effects.map((effect) => effect.ref)).toContain(
      'srd-5.2.1/elven-lineage-wood-elf-wood-elf-speed-increase-speed',
    );
    expect(deriveSheet(sheet).speed).toBe(35);
  });

  it('reads a movement mode and a sense into the derived sheet', async () => {
    await saveCharacter(port, characterFixture);
    await port.run(
      `INSERT INTO effect (source_id, slug, name, base_value)
       VALUES ((SELECT id FROM source WHERE slug = 'my-homebrew'), 'roving-test', 'Roving', 0)`,
    );
    const effectRow = await port.get<{ id: number }>(
      `SELECT id FROM effect WHERE slug = 'roving-test'`,
    );
    if (effectRow === undefined) throw new Error('the effect did not save');
    await port.run(
      `INSERT INTO effect_speed (effect_id, kind, speed_delta)
       VALUES (?, 'climb', 0), (?, 'swim', 0)`,
      [effectRow.id, effectRow.id],
    );
    await port.run(
      `INSERT INTO effect_sense (effect_id, kind, range_feet)
       VALUES (?, 'blindsight', 30)`,
      [effectRow.id],
    );
    await port.run(
      `INSERT INTO feature_effect (feature_id, effect_id)
       VALUES ((SELECT id FROM feature WHERE slug = 'improved-critical'), ?)`,
      [effectRow.id],
    );

    const sheet = await loadSheet(port, characterFixture.uuid);
    if (sheet === undefined) throw new Error('the character did not load');
    const derived = deriveSheet(sheet);

    expect(derived.speeds).toEqual([
      { kind: 'walk', value: 30 },
      { kind: 'climb', value: 30 },
      { kind: 'swim', value: 30 },
    ]);
    expect(derived.senses).toEqual([{ kind: 'blindsight', rangeFeet: 30 }]);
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
        rollLog: [logRow()],
      }),
    );

    const file = JSON.parse(await exportCharacter(port, characterFixture.uuid));

    expect(file.character.effects).toHaveLength(1);
    expect(file.character.combat).toBeUndefined();
    expect(file.character.rollLog).toBeUndefined();
  });
});
