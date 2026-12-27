import { NodeSqlitePort } from '../testing/node-sqlite.port';
import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import { exportPack } from './exportPack';
import { removePack } from './removePack';
import { importPack, PackImportError } from './importPack';
import { PackValidationError } from './validatePack';
import { SRD_SQL, packFixture } from '../testing/pack-fixture';
import type { PackClass, PackFeat, PackFile, PackItem, PackSpell } from '../models/ContentPack';

/** The pack format is the round trip: import a file, export it, get the same
 *  file back. The other tests pin the cases the round trip cannot show. */
describe('importing a pack', () => {
  let port: NodeSqlitePort;

  const anEnvelope = (key = 'my-homebrew'): PackFile => ({
    format: 'ember-codex.pack',
    formatVersion: 1,
    source: {
      key,
      name: 'My Homebrew',
      version: '1.0.0',
      license: null,
      attribution: null,
    },
  });

  const aSpell = (overrides: Partial<PackSpell> = {}): PackSpell => ({
    key: 'searing-smite',
    name: 'Searing Smite',
    spellLevel: 1,
    school: 'evocation',
    castingTime: '1 action',
    spellRange: 'Self',
    duration: '1 round',
    concentration: false,
    ritual: false,
    verbal: true,
    somatic: false,
    material: false,
    materialCostCp: 0,
    ...overrides,
  });

  const speciesAndBackground = (speed: number): PackFile => ({
    ...anEnvelope(),
    species: [{ key: 'elf', name: 'Elf', size: 'medium', speed }],
    backgrounds: [{ key: 'wayfarer', name: 'Wayfarer', abilities: ['CON', 'DEX', 'WIS'] }],
  });

  const alertFeat: PackFeat = {
    key: 'alert',
    name: 'Alert',
    description: 'x',
    category: 'general',
  };

  const featPack = (version: string, withFeat: boolean): PackFile => ({
    ...speciesAndBackground(30),
    source: { ...anEnvelope().source, version },
    feats: withFeat ? [alertFeat] : [],
    backgrounds: [
      {
        key: 'wayfarer',
        name: 'Wayfarer',
        abilities: ['CON', 'DEX', 'WIS'],
        originFeats: withFeat ? ['alert'] : [],
      },
    ],
  });

  const rowCount = async (table: string): Promise<number> =>
    (await port.get<{ n: number }>(`SELECT COUNT(*) AS n FROM "${table}"`))!.n;

  /** The minimum a character needs, so a test can then point one table at the
   *  content it is about to remove. */
  const addCharacter = async (name = 'Thia'): Promise<number> => {
    const species = await port.get<{ id: number }>('SELECT id FROM species WHERE slug = ?', ['elf']);
    const background = await port.get<{ id: number }>(
      'SELECT id FROM background WHERE slug = ?',
      ['wayfarer'],
    );
    await port.run(
      `INSERT INTO player_character (uuid, name, species_id, background_id, hp_max, hp_current)
       VALUES (?, ?, ?, ?, 10, 10)`,
      ['00000000-0000-0000-0000-000000000001', name, species!.id, background!.id],
    );
    return (await port.get<{ id: number }>('SELECT id FROM player_character WHERE name = ?', [name]))!
      .id;
  };

  const giveOriginFeat = async (characterId: number, slug: string): Promise<void> => {
    const feat = await port.get<{ id: number }>('SELECT id FROM feat WHERE slug = ?', [slug]);
    await port.run(
      `INSERT INTO character_origin_feat (character_id, feat_id, origin)
       VALUES (?, ?, 'background')`,
      [characterId, feat!.id],
    );
  };

  beforeEach(async () => {
    port = new NodeSqlitePort();
    await port.open();
    await runMigrations(port, MIGRATIONS);
    await port.exec(SRD_SQL);
  });

  afterEach(async () => {
    await port.close();
  });

  it('gives back the file it imported', async () => {
    await importPack(port, packFixture);

    const exported = JSON.parse(await exportPack(port, 'my-homebrew'));
    expect(exported).toEqual(packFixture);
  });

  it('imports the same file twice without duplicating a row', async () => {
    await importPack(port, packFixture);
    await importPack(port, packFixture);

    expect(await rowCount('skill')).toBe(2);
    expect(await rowCount('species_variant')).toBe(1);
    expect(await rowCount('feature')).toBe(6);
    expect(await rowCount('effect')).toBe(8);
    expect(await rowCount('damage_modifier')).toBe(1);
    expect(await rowCount('class_skill_choice')).toBe(1);
    expect(await rowCount('class_tool_choice')).toBe(2);
  });

  describe('replace in place', () => {
    it('keeps a matched row id, so the character pointing at it needs no remapping', async () => {
      await importPack(port, speciesAndBackground(30));
      const characterId = await addCharacter();
      const before = await port.get<{ species_id: number }>(
        'SELECT species_id FROM player_character WHERE id = ?',
        [characterId],
      );
      const speciesId = before!.species_id;

      await importPack(port, speciesAndBackground(35));

      const after = await port.get<{ species_id: number; speed: number }>(
        `SELECT pc.species_id, s.speed
           FROM player_character pc JOIN species s ON s.id = pc.species_id
          WHERE pc.id = ?`,
        [characterId],
      );
      expect(after).toEqual({ species_id: speciesId, speed: 35 });
    });

    it('updates a pack-owned skill in place', async () => {
      const skillPack = (name: string): PackFile => ({
        ...anEnvelope(),
        skills: [{ key: 'skyriding', name, ability: 'DEX' }],
      });

      await importPack(port, skillPack('Skyriding'));
      const first = await port.get<{ id: number }>('SELECT id FROM skill WHERE slug = ?', [
        'skyriding',
      ]);

      await importPack(port, skillPack('Skyriding (revised)'));

      const second = await port.get<{ id: number; name: string }>(
        'SELECT id, name FROM skill WHERE slug = ?',
        ['skyriding'],
      );
      expect(second).toEqual({ id: first!.id, name: 'Skyriding (revised)' });
    });

    it('drops an effect child the file no longer names', async () => {
      await importPack(port, packFixture);
      await importPack(port, {
        ...packFixture,
        effects: [
          { key: 'ancestral-boon', name: 'Ancestral Boon', baseValue: 0 },
          { key: 'giants-blood', name: "Giant's Blood", baseValue: 0 },
        ],
      });

      expect(await rowCount('effect_speed')).toBe(0);
      expect(await rowCount('effect_size')).toBe(0);
      expect(await rowCount('effect_language')).toBe(0);
    });

    it('refuses to redefine a global vocabulary slug before writing anything', async () => {
      await expect(
        importPack(port, {
          ...anEnvelope(),
          conditions: [{ key: 'poisoned', name: 'Poisoned' }],
        }),
      ).rejects.toBeInstanceOf(PackValidationError);

      // The custom pack and the SRD: the refused pack wrote nothing.
      expect(await rowCount('source')).toBe(2);
    });

    it('gives another pack its own row for the same slug', async () => {
      await importPack(port, {
        ...anEnvelope('my-homebrew'),
        skills: [{ key: 'skyriding', name: 'Mine', ability: 'DEX' }],
      });
      await importPack(port, {
        ...anEnvelope('other-pack'),
        skills: [{ key: 'skyriding', name: 'Theirs', ability: 'DEX' }],
      });

      const rows = await port.all<{ name: string }>(
        `SELECT name FROM skill WHERE slug = 'skyriding' ORDER BY name`,
      );
      expect(rows.map((row) => row.name)).toEqual(['Mine', 'Theirs']);
    });
  });

  describe('removed content', () => {
    it('keeps a feat a character uses when the new version drops it', async () => {
      await importPack(port, featPack('1.0.0', true));
      const characterId = await addCharacter();
      await giveOriginFeat(characterId, 'alert');

      const result = await importPack(port, featPack('2.0.0', false));

      expect(result.warnings.some((warning) => warning.includes('alert'))).toBe(true);
      expect(await rowCount('feat')).toBe(1);
      const source = await port.get<{ version: string }>(
        'SELECT version FROM source WHERE slug = ?',
        ['my-homebrew'],
      );
      expect(source!.version).toBe('2.0.0');
    });

    it('keeps an in-use row and still writes the rest of the new version', async () => {
      await importPack(port, featPack('1.0.0', true));
      const characterId = await addCharacter();
      await giveOriginFeat(characterId, 'alert');

      const result = await importPack(port, featPack('2.0.0', false));

      expect(result.warnings).toHaveLength(1);
      expect(await rowCount('feat')).toBe(1);
      const background = await port.get<{ originFeat: number }>(
        `SELECT COUNT(*) AS originFeat FROM background_origin_feat
          WHERE background_id = (SELECT id FROM background WHERE slug = ?)`,
        ['wayfarer'],
      );
      expect(background!.originFeat).toBe(0);
    });

    it('keeps a pack-owned condition a character has', async () => {
      const conditionPack = (withCondition: boolean): PackFile => ({
        ...speciesAndBackground(30),
        conditions: withCondition ? [{ key: 'marked', name: 'Marked' }] : [],
      });

      await importPack(port, conditionPack(true));
      const characterId = await addCharacter();
      const conditionId = (await port.get<{ id: number }>(
        'SELECT id FROM condition WHERE slug = ?',
        ['marked'],
      ))!.id;
      await port.run(
        'INSERT INTO character_condition (character_id, condition_id) VALUES (?, ?)',
        [characterId, conditionId],
      );

      const result = await importPack(port, conditionPack(false));

      expect(result.warnings.some((warning) => warning.includes('marked'))).toBe(true);
      expect(
        await port.get<{ id: number }>('SELECT id FROM condition WHERE slug = ?', ['marked']),
      ).toBeDefined();
    });

    it('keeps an item a character resistance cites', async () => {
      const emberDagger: PackItem = {
        key: 'ember-dagger',
        name: 'Ember Dagger',
        weight: 1,
        costCp: 500,
        requiresAttunement: false,
      };
      const itemPack = (withDagger: boolean): PackFile => ({
        ...speciesAndBackground(30),
        items: withDagger ? [emberDagger] : [],
      });

      await importPack(port, itemPack(true));
      const characterId = await addCharacter();
      const damageType = await port.get<{ id: number }>(
        'SELECT id FROM damage_type WHERE slug = ?',
        ['fire'],
      );
      const item = await port.get<{ id: number }>('SELECT id FROM item WHERE slug = ?', [
        'ember-dagger',
      ]);
      await port.run(
        `INSERT INTO character_damage_modifier (character_id, damage_type_id, relation, item_id)
         VALUES (?, ?, 'resistant', ?)`,
        [characterId, damageType!.id, item!.id],
      );

      const result = await importPack(port, itemPack(false));

      expect(result.warnings.some((warning) => warning.includes('ember-dagger'))).toBe(true);
      expect(await rowCount('item')).toBe(1);
    });
  });

  describe('keep both', () => {
    it('installs the new version under a new key and marks the old one superseded', async () => {
      await importPack(port, speciesAndBackground(30));
      const characterId = await addCharacter();
      const oldSpecies = (await port.get<{ species_id: number }>(
        'SELECT species_id FROM player_character WHERE id = ?',
        [characterId],
      ))!.species_id;

      await importPack(port, speciesAndBackground(35), {
        mode: 'keep-both',
        newSlug: 'my-homebrew-2',
      });

      const oldSource = await port.get<{ id: number; superseded_by: number | null }>(
        'SELECT id, superseded_by FROM source WHERE slug = ?',
        ['my-homebrew'],
      );
      const newSource = await port.get<{ id: number }>('SELECT id FROM source WHERE slug = ?', [
        'my-homebrew-2',
      ]);
      expect(oldSource!.superseded_by).toBe(newSource!.id);

      const character = await port.get<{ species_id: number }>(
        'SELECT species_id FROM player_character WHERE id = ?',
        [characterId],
      );
      expect(character!.species_id).toBe(oldSpecies);
      expect(
        await port.get<{ speed: number }>('SELECT speed FROM species WHERE id = ?', [oldSpecies]),
      ).toEqual({ speed: 30 });
      expect(
        await port.get<{ speed: number }>(
          `SELECT s.speed FROM species s
             JOIN source o ON o.id = s.source_id
            WHERE o.slug = 'my-homebrew-2'`,
        ),
      ).toEqual({ speed: 35 });
    });

    it('requires a new key rather than deriving one', async () => {
      await importPack(port, speciesAndBackground(30));
      await expect(
        importPack(port, speciesAndBackground(35), { mode: 'keep-both' }),
      ).rejects.toThrow(/choose a new key to keep both/);
    });
  });

  it('rolls back a pack whose last row breaks a CHECK', async () => {
    const bad: PackFile = {
      ...anEnvelope(),
      species: [{ key: 'elf', name: 'Elf', size: 'medium', speed: 30 }],
      spells: [aSpell({ school: 'not-a-school' as never })],
    };

    await expect(importPack(port, bad)).rejects.toBeInstanceOf(Error);

    expect(await port.get<{ n: number }>(`SELECT COUNT(*) AS n FROM source WHERE slug = 'my-homebrew'`)).toEqual({ n: 0 });
    expect(await rowCount('species')).toBe(0);
    const version = await port.get<{ user_version: number }>('PRAGMA user_version');
    expect(version!.user_version).toBe(MIGRATIONS.length);
  });

  it('refuses a premade variant that belongs to another species', async () => {
    const fighter: PackClass = {
      key: 'fighter',
      name: 'Fighter',
      hitDie: 10,
      spellcastingAbility: null,
      castingProgression: 'none',
      weaponCategories: [],
      features: [],
      slotRecovery: null,
    };
    const bad: PackFile = {
      ...anEnvelope(),
      species: [
        {
          key: 'elf',
          name: 'Elf',
          size: 'medium',
          speed: 30,
          variants: [{ key: 'high-elf', name: 'High Elf', variantKind: 'lineage' }],
        },
        { key: 'human', name: 'Human', size: 'medium', speed: 30 },
      ],
      backgrounds: [{ key: 'wayfarer', name: 'Wayfarer', abilities: ['CON', 'DEX', 'WIS'] }],
      classes: [fighter],
      premades: [
        {
          key: 'wrong-variant',
          name: 'Wrong Variant',
          class: 'fighter',
          species: 'human',
          variant: 'high-elf',
          background: 'wayfarer',
        },
      ],
    };

    await expect(importPack(port, bad)).rejects.toThrow(
      /premade "wrong-variant" chooses variant "high-elf" which does not belong to species "human"/,
    );
    expect(await rowCount('premade')).toBe(0);
  });

  it('looks a damage modifier up instead of inserting a duplicate on re-import', async () => {
    const itemPack: PackFile = {
      ...anEnvelope(),
      items: [
        {
          key: 'ember-dagger',
          name: 'Ember Dagger',
          weight: 1,
          costCp: 500,
          requiresAttunement: false,
          damageModifiers: [{ damageType: 'fire', relation: 'resistant' }],
        },
      ],
    };

    await importPack(port, itemPack);
    await importPack(port, itemPack);

    expect(await rowCount('damage_modifier')).toBe(1);
  });

  it('links a weapon to ammunition that appears later in the file', async () => {
    const pack: PackFile = {
      ...anEnvelope(),
      items: [
        {
          key: 'shortbow',
          name: 'Shortbow',
          weight: 2,
          costCp: 25,
          requiresAttunement: false,
          weapon: {
            category: 'simple_ranged',
            damageDice: '1d6',
            damageType: 'piercing',
            masteryProperty: 'vex',
            ammunition: 'arrow',
          },
        },
        { key: 'arrow', name: 'Arrow', weight: 0.05, costCp: 1, requiresAttunement: false, ammunition: true },
      ],
    };

    await importPack(port, pack);

    const row = await port.get<{ ammunition_id: number | null }>(
      `SELECT w.ammunition_id
         FROM weapon w JOIN item i ON i.id = w.item_id
        WHERE i.slug = 'shortbow'`,
    );
    expect(row!.ammunition_id).not.toBeNull();
  });

  it('reads a single-number thrown range as its normal range', async () => {
    const pack: PackFile = {
      ...anEnvelope(),
      items: [
        {
          key: 'javelin',
          name: 'Javelin',
          weight: 2,
          costCp: 50,
          requiresAttunement: false,
          weapon: {
            category: 'simple_melee',
            damageDice: '1d6',
            damageType: 'piercing',
            thrownRange: 30,
          },
        },
      ],
    };

    await importPack(port, pack);

    const row = await port.get<{ thrown_range: number; thrown_range_long: number | null }>(
      `SELECT w.thrown_range, w.thrown_range_long
         FROM weapon w JOIN item i ON i.id = w.item_id
        WHERE i.slug = 'javelin'`,
    );
    expect(row).toEqual({ thrown_range: 30, thrown_range_long: null });
  });

  it('refuses a weapon that references an item which is not ammunition', async () => {
    const pack: PackFile = {
      ...anEnvelope(),
      items: [
        { key: 'rope', name: 'Rope', weight: 5, costCp: 1, requiresAttunement: false },
        {
          key: 'shortbow',
          name: 'Shortbow',
          weight: 2,
          costCp: 25,
          requiresAttunement: false,
          weapon: {
            category: 'simple_ranged',
            damageDice: '1d6',
            damageType: 'piercing',
            masteryProperty: 'vex',
            ammunition: 'rope',
          },
        },
      ],
    };

    await expect(importPack(port, pack)).rejects.toThrow(
      /weapon "shortbow" references "rope" but that item is not ammunition/,
    );
    expect(await rowCount('item')).toBe(0);
  });

  it('stores a weapon with no mastery property as NULL', async () => {
    const pack: PackFile = {
      ...anEnvelope(),
      items: [
        {
          key: 'plain-blade',
          name: 'Plain Blade',
          weight: 1,
          costCp: 100,
          requiresAttunement: false,
          weapon: {
            category: 'simple_melee',
            damageDice: '1d6',
            damageType: 'slashing',
          },
        },
      ],
    };

    await importPack(port, pack);

    const row = await port.get<{ mastery_property_id: number | null }>(
      `SELECT w.mastery_property_id
         FROM weapon w
         JOIN item i ON i.id = w.item_id
        WHERE i.slug = 'plain-blade'`,
    );
    expect(row).toEqual({ mastery_property_id: null });

    const exported = JSON.parse(await exportPack(port, 'my-homebrew'));
    expect(exported.items[0].weapon).not.toHaveProperty('masteryProperty');
  });

  it('round-trips the delivery and recharge values the schema allows', async () => {
    const pack: PackFile = {
      ...anEnvelope(),
      spells: [
        aSpell({
          key: 'beacon',
          name: 'Beacon',
          damageTypes: [{ damageType: 'radiant', selection: 'fixed', delivery: 'beam' }],
        }),
      ],
      effects: [
        {
          key: 'beacon-glow',
          name: 'Beacon Glow',
          baseValue: 0,
          recharge: { interval: 'permanent', usesMax: 1 },
        },
      ],
    };

    await importPack(port, pack);

    const exported = JSON.parse(await exportPack(port, 'my-homebrew'));
    expect(exported.spells[0].damageTypes[0].delivery).toBe('beam');
    expect(exported.effects[0].recharge.interval).toBe('permanent');
  });

  it('stores the round count a spell duration prints', async () => {
    const pack: PackFile = {
      ...anEnvelope(),
      spells: [
        aSpell({ key: 'bless', name: 'Bless', duration: 'Concentration, up to 1 minute' }),
      ],
    };

    await importPack(port, pack);

    const row = await port.get<{ duration_rounds: number | null }>(
      'SELECT duration_rounds FROM spell WHERE slug = ?',
      ['bless'],
    );
    expect(row?.duration_rounds).toBe(10);
  });

  it('round-trips the conditional bases, fractions and ability filters', async () => {
    const pack: PackFile = {
      ...anEnvelope(),
      effects: [
        {
          key: 'conditional',
          name: 'Conditional',
          baseValue: 0,
          rollModifiers: [
            {
              scope: 'ability_check',
              kind: 'proficiency',
              multiplier: { numerator: 1, denominator: 2 },
              when: { kind: 'not_proficient' },
            },
            {
              scope: 'ability_check',
              kind: 'ability',
              basis: 'STR',
              multiplier: { numerator: 1, denominator: 2 },
            },
            {
              scope: 'ability_check',
              kind: 'level',
              multiplier: { numerator: 1, denominator: 2 },
            },
            { scope: 'save', kind: 'advantage', ability: 'STR' },
            { scope: 'save', kind: 'advantage', ability: 'DEX' },
          ],
        },
      ],
    };

    await importPack(port, pack);

    const exported = JSON.parse(await exportPack(port, 'my-homebrew'));
    expect(exported.effects[0].rollModifiers).toEqual([
      {
        scope: 'ability_check',
        kind: 'ability',
        basis: 'STR',
        multiplier: { numerator: 1, denominator: 2 },
      },
      {
        scope: 'ability_check',
        kind: 'level',
        multiplier: { numerator: 1, denominator: 2 },
      },
      {
        scope: 'ability_check',
        kind: 'proficiency',
        multiplier: { numerator: 1, denominator: 2 },
        when: { kind: 'not_proficient' },
      },
      { scope: 'save', kind: 'advantage', amount: 0, ability: 'DEX' },
      { scope: 'save', kind: 'advantage', amount: 0, ability: 'STR' },
    ]);
  });

  it('round-trips an AC formula and a flat AC bonus', async () => {
    const pack: PackFile = {
      ...anEnvelope(),
      effects: [
        {
          key: 'mage-armor-ac',
          name: 'Mage Armor',
          baseValue: 0,
          armourClass: { kind: 'formula', base: 13, abilities: ['DEX'] },
        },
        {
          key: 'shield-ac',
          name: 'Shield',
          baseValue: 0,
          armourClass: { kind: 'bonus', base: 5 },
        },
      ],
    };

    await importPack(port, pack);

    const exported = JSON.parse(await exportPack(port, 'my-homebrew'));
    expect(exported.effects).toEqual([
      {
        key: 'mage-armor-ac',
        name: 'Mage Armor',
        baseValue: 0,
        armourClass: { kind: 'formula', base: 13, abilities: ['DEX'] },
      },
      {
        key: 'shield-ac',
        name: 'Shield',
        baseValue: 0,
        armourClass: { kind: 'bonus', base: 5 },
      },
    ]);
  });

  it('round-trips a doubled speed, a fixed speed and a minimum AC', async () => {
    const effects = [
      {
        key: 'barkskin-ac',
        name: 'Barkskin',
        baseValue: 0,
        armourClass: { kind: 'minimum' as const, base: 17 },
      },
      {
        key: 'haste-speed',
        name: 'Haste',
        baseValue: 0,
        speeds: [
          { kind: 'fly' as const, speedDelta: 0, fixed: 60 },
          { kind: 'walk' as const, speedDelta: 0, multiplier: 2 },
        ],
      },
    ];

    await importPack(port, { ...anEnvelope(), effects });

    const exported = JSON.parse(await exportPack(port, 'my-homebrew'));
    expect(exported.effects).toEqual(effects);
  });

  it('round-trips damage dealt on its own, at the base slot and above', async () => {
    const cold = (appears: string, crossed: string) => [
      { dice: appears, type: 'cold' },
      { dice: crossed, type: 'cold', separate: true },
    ];
    const [appears, crossed] = cold('10d6', '5d6');
    const base = [appears, { ...crossed, save: 'CON' as const }];
    const spells = [
      aSpell({
        key: 'frost-fence',
        name: 'Frost Fence',
        damage: base,
        scaling: [{ level: 7, damage: cold('12d6', '6d6') }],
      }),
    ];

    await importPack(port, { ...anEnvelope(), spells });

    const exported = JSON.parse(await exportPack(port, 'my-homebrew'));
    expect(exported.spells[0].damage).toEqual(base);
    expect(exported.spells[0].scaling[0].damage).toEqual(cold('12d6', '6d6'));
  });

  it('round-trips a heal step bonus', async () => {
    const pack: PackFile = {
      ...anEnvelope(),
      classes: [
        {
          key: 'fighter',
          name: 'Fighter',
          hitDie: 10,
          spellcastingAbility: null,
          castingProgression: 'none',
          weaponCategories: [],
          slotRecovery: null,
          features: [
            {
              key: 'second-wind',
              name: 'Second Wind',
              description: 'x',
              level: 1,
              actions: [
                {
                  key: 'second-wind',
                  name: 'Second Wind',
                  activation: 'bonus_action',
                  steps: [
                    {
                      kind: 'heal',
                      dice: '1d10',
                      bonus: { kind: 'class_level', class: 'fighter' },
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    await importPack(port, pack);

    const exported = JSON.parse(await exportPack(port, 'my-homebrew'));
    expect(exported.classes[0].features[0].actions[0].steps[0]).toEqual({
      kind: 'heal',
      dice: '1d10',
      bonus: { kind: 'class_level', class: 'fighter' },
    });
  });

  it('round-trips a timed resistance and a save proficiency', async () => {
    const pack: PackFile = {
      ...anEnvelope(),
      effects: [
        {
          key: 'ward',
          name: 'Ward',
          baseValue: 0,
          damageModifiers: [{ damageType: 'fire', relation: 'resistant' }],
          saveProficiencies: ['WIS'],
        },
      ],
    };

    await importPack(port, pack);

    const exported = JSON.parse(await exportPack(port, 'my-homebrew'));
    expect(exported.effects[0]).toMatchObject({
      damageModifiers: [{ damageType: 'fire', relation: 'resistant' }],
      saveProficiencies: ['WIS'],
    });
  });

  it('round-trips a choice pool and level band', async () => {
    const pack: PackFile = {
      ...anEnvelope(),
      classes: [
        {
          key: 'wizard',
          name: 'Wizard',
          hitDie: 6,
          spellcastingAbility: 'INT',
          castingProgression: 'full',
          weaponCategories: [],
          slotRecovery: null,
          preparedPool: [{ level: 10, classes: ['z-pool'] }],
          features: [
            {
              key: 'spell-mastery',
              name: 'Spell Mastery',
              description: 'x',
              level: 18,
              freeCast: 'at_will',
              choices: [
                {
                  key: 'mastery-1',
                  kind: 'spell',
                  choose: 1,
                  pool: 'spellbook',
                  minSpellLevel: 1,
                  maxSpellLevel: 1,
                  counts: [{ level: 18, count: 1 }],
                },
                { key: 'secrets', kind: 'spell', choose: 1, pool: 'any_class' },
              ],
            },
          ],
        },
        {
          key: 'z-pool',
          name: 'Pool',
          hitDie: 8,
          spellcastingAbility: null,
          castingProgression: 'none',
          slotRecovery: null,
        },
      ],
    };

    await importPack(port, pack);

    const exported = JSON.parse(await exportPack(port, 'my-homebrew'));
    expect(exported.classes[0].features[0].freeCast).toBe('at_will');
    expect(exported.classes[0].features[0].choices[0]).toMatchObject({
      key: 'mastery-1',
      pool: 'spellbook',
      minSpellLevel: 1,
      maxSpellLevel: 1,
    });
    expect(exported.classes[0].features[0].choices[1]).toMatchObject({
      key: 'secrets',
      pool: 'any_class',
    });
    expect(exported.classes[0].preparedPool).toEqual([
      { level: 10, classes: ['z-pool'] },
    ]);
  });

  it('round-trips the class a spell choice draws its list from', async () => {
    const aClassWith = (key: string, features: PackClass['features']): PackClass => ({
      key,
      name: key,
      hitDie: 8,
      spellcastingAbility: null,
      castingProgression: 'none',
      weaponCategories: [],
      slotRecovery: null,
      features,
    });
    const pack: PackFile = {
      ...anEnvelope(),
      classes: [
        aClassWith('warlock', []),
        aClassWith('ranger', [
          {
            key: 'void-style',
            name: 'Void Style',
            description: 'x',
            level: 2,
            choices: [{ key: 'cantrips', kind: 'spell', choose: 2, spellClass: 'warlock' }],
          },
        ]),
      ],
      feats: [
        {
          key: 'void-warrior',
          name: 'Void Warrior',
          description: 'x',
          category: 'fighting_style',
          choices: [{ key: 'cantrips', kind: 'spell', choose: 2, spellClass: 'warlock' }],
        },
      ],
    };

    await importPack(port, pack);

    const exported = JSON.parse(await exportPack(port, 'my-homebrew'));
    const ranger = exported.classes.find((entry: { key: string }) => entry.key === 'ranger');
    expect(ranger.features[0].choices[0].spellClass).toBe('warlock');
    expect(exported.feats[0].choices[0].spellClass).toBe('warlock');
  });

  it('round-trips a metamagic option and a fixed free cast', async () => {
    const pack: PackFile = {
      ...anEnvelope(),
      spells: [aSpell({ key: 'divine-smite', name: 'Divine Smite', spellLevel: 1 })],
      metamagics: [
        {
          key: 'quickened-spell',
          name: 'Quickened Spell',
          description: 'x',
          cost: 2,
          effect: { activation: 'bonus_action' },
        },
      ],
      classes: [
        {
          key: 'sorcerer',
          name: 'Sorcerer',
          hitDie: 6,
          spellcastingAbility: 'CHA',
          castingProgression: 'full',
          weaponCategories: [],
          slotRecovery: null,
          features: [
            {
              key: 'sorcerer-metamagic',
              name: 'Metamagic',
              description: 'x',
              level: 2,
              choices: [
                {
                  key: 'metamagic',
                  kind: 'metamagic',
                  choose: 2,
                  options: [{ metamagic: 'quickened-spell' }],
                },
              ],
              freeSpells: [{ spell: 'divine-smite', interval: 'long_rest' }],
            },
          ],
        },
      ],
    };

    await importPack(port, pack);

    const exported = JSON.parse(await exportPack(port, 'my-homebrew'));
    expect(exported.metamagics).toEqual([
      {
        key: 'quickened-spell',
        name: 'Quickened Spell',
        description: 'x',
        cost: 2,
        effect: { activation: 'bonus_action' },
      },
    ]);
    expect(exported.classes[0].features[0].choices[0].options).toEqual([
      { metamagic: 'quickened-spell' },
    ]);
    expect(exported.classes[0].features[0].freeSpells).toEqual([
      { spell: 'divine-smite', interval: 'long_rest' },
    ]);
  });

  it('round-trips an effect attached to a spell', async () => {
    const pack: PackFile = {
      ...anEnvelope(),
      spells: [
        aSpell({
          key: 'shield',
          name: 'Shield',
          effects: [
            {
              key: 'shield-ac',
              name: 'Shield',
              baseValue: 0,
              armourClass: { kind: 'bonus', base: 5 },
            },
          ],
        }),
      ],
    };

    await importPack(port, pack);

    const exported = JSON.parse(await exportPack(port, 'my-homebrew'));
    expect(exported.spells[0].effects).toEqual([
      {
        key: 'shield-ac',
        name: 'Shield',
        baseValue: 0,
        armourClass: { kind: 'bonus', base: 5 },
      },
    ]);
  });

  it('round-trips the effect an activation starts, with its duration', async () => {
    const pack: PackFile = {
      ...anEnvelope(),
      effects: [
        {
          key: 'rage',
          name: 'Rage',
          baseValue: 0,
          rollModifiers: [
            { scope: 'ability_check', kind: 'advantage', ability: 'STR' },
          ],
        },
      ],
      classes: [
        {
          key: 'barbarian',
          name: 'Barbarian',
          hitDie: 12,
          spellcastingAbility: null,
          castingProgression: 'none',
          weaponCategories: [],
          features: [
            {
              key: 'rage-feature',
              name: 'Rage',
              description: 'You can enter a Rage.',
              level: 1,
              actions: [
                {
                  key: 'rage-action',
                  name: 'Rage',
                  activation: 'bonus_action',
                  steps: [
                    {
                      kind: 'apply_effect',
                      name: 'Rage',
                      effect: 'rage',
                      duration: { kind: 'minutes', amount: 1, expiresOn: 'turn_end' },
                    },
                  ],
                },
              ],
            },
          ],
          slotRecovery: null,
        },
      ],
    };

    await importPack(port, pack);

    const exported = JSON.parse(await exportPack(port, 'my-homebrew'));
    expect(exported.classes[0].features[0].actions[0].steps[0]).toMatchObject({
      kind: 'apply_effect',
      effect: 'rage',
      duration: { kind: 'minutes', amount: 1, expiresOn: 'turn_end' },
    });
  });

  it('resolves a reference to another installed pack by its slug', async () => {
    const pack: PackFile = {
      ...anEnvelope(),
      spells: [aSpell({ key: 'borrowed', name: 'Borrowed' })],
      classes: [
        {
          key: 'borrower',
          name: 'Borrower',
          hitDie: 8,
          spellcastingAbility: null,
          castingProgression: 'none',
          weaponCategories: [],
          features: [],
          slotRecovery: null,
          spells: ['srd-lite/fireball', 'borrowed'],
        },
      ],
    };

    await importPack(port, pack);
    const rows = await port.all<{ slug: string }>(
      `SELECT s.slug
         FROM class_spell cs
         JOIN spell s ON s.id = cs.spell_id
        WHERE cs.class_id = (SELECT id FROM class WHERE slug = 'borrower')
        ORDER BY s.slug`,
    );
    expect(rows.map((row) => row.slug)).toEqual(['borrowed', 'fireball']);
  });

  it('names the pack a qualified reference points at when it is not installed', async () => {
    const pack: PackFile = {
      ...anEnvelope(),
      classes: [
        {
          key: 'borrower',
          name: 'Borrower',
          hitDie: 8,
          spellcastingAbility: null,
          castingProgression: 'none',
          weaponCategories: [],
          features: [],
          slotRecovery: null,
          spells: ['srd-9/fireball'],
        },
      ],
    };

    await expect(importPack(port, pack)).rejects.toThrow(/no pack "srd-9" is installed/);
  });

  it('round-trips a subclass that casts on its own', async () => {
    const pack: PackFile = {
      ...anEnvelope(),
      spells: [aSpell({ key: 'shield', name: 'Shield' })],
      classes: [
        {
          key: 'fighter',
          name: 'Fighter',
          hitDie: 10,
          spellcastingAbility: null,
          castingProgression: 'none',
          weaponCategories: [],
          features: [],
          slotRecovery: null,
          subclasses: [
            {
              key: 'spellblade',
              name: 'Spellblade',
              unlockLevel: 3,
              spellcastingAbility: 'INT',
              cantripCounts: [{ level: 3, cantrips: 2 }],
              preparedCounts: [{ level: 3, maxPrepared: 3 }],
              spellSlots: [{ level: 3, slotLevel: 1, slotCount: 2 }],
              spells: ['shield'],
            },
          ],
        },
      ],
    };

    await importPack(port, pack);

    const exported = JSON.parse(await exportPack(port, 'my-homebrew'));
    expect(exported.classes[0].subclasses[0]).toMatchObject({
      spellcastingAbility: 'INT',
      cantripCounts: [{ level: 3, cantrips: 2 }],
      preparedCounts: [{ level: 3, maxPrepared: 3 }],
      spellSlots: [{ level: 3, slotLevel: 1, slotCount: 2 }],
      spells: ['shield'],
    });
  });

  describe('a subclass feature that replaces a class feature', () => {
    const aFighter = (key: string, subclasses: PackClass['subclasses']): PackClass => ({
      key: 'fighter',
      name: 'Fighter',
      hitDie: 10,
      spellcastingAbility: null,
      castingProgression: 'none',
      weaponCategories: [],
      slotRecovery: null,
      features: [{ key: 'second-wind', name: 'Second Wind', description: 'Heal.', level: 1 }],
      subclasses,
    });

    const aHero = (replaces: string) => ({
      key: 'hero',
      name: 'Hero',
      unlockLevel: 1,
      recommendedLevel: 3,
      features: [
        { key: 'heroic-stand', name: 'Heroic Stand', description: 'Stand.', level: 1, replaces },
      ],
    });

    const featureRow = (slug: string) =>
      port.get<{ id: number; replaces_feature_id: number | null }>(
        'SELECT id, replaces_feature_id FROM feature WHERE slug = ?',
        [slug],
      );

    it('stores the replaced feature and the recommended level, and exports both', async () => {
      const pack: PackFile = { ...anEnvelope(), classes: [aFighter('fighter', [aHero('second-wind')])] };

      await importPack(port, pack);

      const replaced = await featureRow('second-wind');
      expect((await featureRow('heroic-stand'))!.replaces_feature_id).toBe(replaced!.id);
      const subclass = await port.get<{ recommended_level: number }>(
        "SELECT recommended_level FROM subclass WHERE slug = 'hero'",
      );
      expect(subclass!.recommended_level).toBe(3);
      const exported = JSON.parse(await exportPack(port, 'my-homebrew'));
      expect(exported.classes[0].subclasses[0].recommendedLevel).toBe(3);
      expect(exported.classes[0].subclasses[0].features[0].replaces).toBe('second-wind');
    });

    it('stores the feature a subclass feature expands, and exports it', async () => {
      const hero = {
        ...aHero('second-wind'),
        features: [
          { key: 'heroic-stand', name: 'Heroic Stand', description: 'Stand.', level: 1, expands: 'second-wind' },
        ],
      };
      const pack: PackFile = { ...anEnvelope(), classes: [aFighter('fighter', [hero])] };

      await importPack(port, pack);

      const row = await port.get<{ expands_feature_id: number | null; replaces_feature_id: number | null }>(
        "SELECT expands_feature_id, replaces_feature_id FROM feature WHERE slug = 'heroic-stand'",
      );
      const target = await featureRow('second-wind');
      expect(row!.expands_feature_id).toBe(target!.id);
      expect(row!.replaces_feature_id).toBeNull();
      const exported = JSON.parse(await exportPack(port, 'my-homebrew'));
      expect(exported.classes[0].subclasses[0].features[0].expands).toBe('second-wind');
    });

    it('keeps the replacement when the pack is imported again', async () => {
      const pack: PackFile = { ...anEnvelope(), classes: [aFighter('fighter', [aHero('second-wind')])] };

      await importPack(port, pack);
      const before = await featureRow('second-wind');
      await importPack(port, pack);

      expect(await featureRow('second-wind')).toEqual(before);
      expect((await featureRow('heroic-stand'))!.replaces_feature_id).toBe(before!.id);
    });

    it('replaces a feature of a class another pack declares', async () => {
      await importPack(port, { ...anEnvelope('base-pack'), classes: [aFighter('fighter', [])] });
      const hero: PackFile = {
        ...anEnvelope('hero-pack'),
        subclasses: [{ class: 'base-pack/fighter', ...aHero('base-pack/second-wind') }],
      };

      await importPack(port, hero);

      const replaced = await featureRow('second-wind');
      expect((await featureRow('heroic-stand'))!.replaces_feature_id).toBe(replaced!.id);
      const exported = JSON.parse(await exportPack(port, 'hero-pack'));
      expect(exported.subclasses[0].features[0].replaces).toBe('base-pack/second-wind');
    });
  });

  describe('features added to a subclass another pack declares', () => {
    const base = (): PackFile => ({
      ...anEnvelope('base-pack'),
      classes: [
        {
          key: 'ranger',
          name: 'Ranger',
          hitDie: 10,
          spellcastingAbility: null,
          castingProgression: 'none',
          weaponCategories: [],
          slotRecovery: null,
          features: [{ key: 'roving', name: 'Roving', description: 'Move.', level: 6 }],
          subclasses: [{ key: 'beast-master', name: 'Beast Master', unlockLevel: 3 }],
        },
      ],
    });
    const extension = (): PackFile => ({
      ...anEnvelope('hero-pack'),
      subclassFeatures: [
        {
          subclass: 'base-pack/beast-master',
          features: [
            {
              key: 'pet-specialization',
              name: 'Pet Specialization',
              description: 'Pet.',
              level: 6,
              replaces: 'base-pack/roving',
            },
          ],
        },
      ],
    });
    const petRow = () =>
      port.get<{ subclass_id: number | null; replaces_feature_id: number | null; source_slug: string }>(
        `SELECT f.subclass_id, f.replaces_feature_id, s.slug AS source_slug
           FROM feature f JOIN source s ON s.id = f.source_id WHERE f.slug = 'pet-specialization'`,
      );

    it('attaches the feature to the subclass and keeps its replacement', async () => {
      await importPack(port, base());

      await importPack(port, extension());

      const subclass = await port.get<{ id: number }>("SELECT id FROM subclass WHERE slug = 'beast-master'");
      const roving = await port.get<{ id: number }>("SELECT id FROM feature WHERE slug = 'roving'");
      expect(await petRow()).toEqual({
        subclass_id: subclass!.id,
        replaces_feature_id: roving!.id,
        source_slug: 'hero-pack',
      });
    });

    it('exports the feature under subclassFeatures, not under the subclass of the other pack', async () => {
      await importPack(port, base());
      await importPack(port, extension());

      const exported = JSON.parse(await exportPack(port, 'hero-pack'));

      expect(exported.subclassFeatures).toEqual([
        {
          subclass: 'base-pack/beast-master',
          features: [expect.objectContaining({ key: 'pet-specialization', replaces: 'base-pack/roving' })],
        },
      ]);
      expect(JSON.parse(await exportPack(port, 'base-pack')).classes[0].subclasses[0].features).toBeUndefined();
    });

    it('is stable when imported again', async () => {
      await importPack(port, base());
      await importPack(port, extension());
      const before = await petRow();

      await importPack(port, extension());

      expect(await petRow()).toEqual(before);
    });

    it('goes away with the pack that added it, and the subclass stays', async () => {
      await importPack(port, base());
      await importPack(port, extension());

      await removePack(port, 'hero-pack');

      expect(await petRow()).toBeUndefined();
      expect(await port.get("SELECT id FROM subclass WHERE slug = 'beast-master'")).toBeDefined();
    });
  });

  it('keeps the spells a feature option grants', async () => {
    const pack: PackFile = {
      ...anEnvelope(),
      spells: [aSpell({ key: 'shield', name: 'Shield' })],
      classes: [
        {
          key: 'fighter',
          name: 'Fighter',
          hitDie: 10,
          spellcastingAbility: null,
          castingProgression: 'none',
          weaponCategories: [],
          slotRecovery: null,
          features: [
            {
              key: 'rune',
              name: 'Rune',
              description: 'Pick one.',
              level: 3,
              choices: [
                {
                  key: 'rune',
                  kind: 'feature_option',
                  choose: 1,
                  options: [{ feature: 'rune-ward' }],
                },
              ],
              options: [
                {
                  key: 'rune-ward',
                  name: 'Ward',
                  description: 'A warding rune.',
                  level: null,
                  grantedSpells: [{ spell: 'shield', grantLevel: 3, replaceable: false }],
                  effects: [{ key: 'ward-sight', name: 'Ward', baseValue: 0, senses: [{ kind: 'darkvision', rangeFeet: 60 }] }],
                },
              ],
            },
          ],
        },
      ],
    };

    await importPack(port, pack);

    const exported = JSON.parse(await exportPack(port, 'my-homebrew'));
    expect(exported.classes[0].features[0].options[0].grantedSpells).toEqual([
      { spell: 'shield', grantLevel: 3, replaceable: false },
    ]);
    expect(exported.classes[0].features[0].options[0].effects).toMatchObject([{ key: 'ward-sight' }]);
  });

  it('keeps the highest prepared total when an older file repeats a level', async () => {
    const pack: PackFile = {
      ...anEnvelope(),
      classes: [
        {
          key: 'star-priest',
          name: 'Star Priest',
          hitDie: 8,
          spellcastingAbility: 'WIS',
          castingProgression: 'full',
          weaponCategories: [],
          features: [],
          slotRecovery: 'long_rest',
          preparedCounts: [
            { level: 1, maxPrepared: 4 },
            { level: 1, maxPrepared: 6 },
          ],
        },
      ],
    };

    await importPack(port, pack);

    const exported = JSON.parse(await exportPack(port, 'my-homebrew'));
    expect(exported.classes[0].preparedCounts).toEqual([{ level: 1, maxPrepared: 6 }]);
  });

  it('adds a spell to a class another pack declares', async () => {
    await importPack(port, {
      ...anEnvelope('host'),
      classes: [
        {
          key: 'warlock',
          name: 'Warlock',
          hitDie: 8,
          spellcastingAbility: 'CHA',
          castingProgression: 'pact',
          slotRecovery: 'long_rest',
        },
      ],
    });

    const guest = (withClass: boolean): PackFile => ({
      ...anEnvelope('guest'),
      spells: [
        aSpell({
          key: 'crooked-ward',
          name: 'Crooked Ward',
          ...(withClass ? { classes: ['host/warlock'] } : {}),
        }),
      ],
    });

    const linked = async (): Promise<number> =>
      (await port.get<{ n: number }>(
        `SELECT COUNT(*) AS n FROM class_spell cs
           JOIN class c ON c.id = cs.class_id
           JOIN spell s ON s.id = cs.spell_id
          WHERE c.slug = 'warlock' AND s.slug = 'crooked-ward'`,
      ))?.n ?? 0;

    await importPack(port, guest(true));
    expect(await linked()).toBe(1);

    await importPack(port, guest(true), { mode: 'replace' });
    expect(await linked()).toBe(1);

    const exported = JSON.parse(await exportPack(port, 'guest'));
    expect(exported.spells[0].classes).toEqual(['host/warlock']);

    await importPack(port, guest(false), { mode: 'replace' });
    expect(await linked()).toBe(0);
  });
});
