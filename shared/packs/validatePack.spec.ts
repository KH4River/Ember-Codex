import { NodeSqlitePort } from '../testing/node-sqlite.port';
import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import { serverTranslator } from '../i18n/server';
import { PackValidationError, packWarnings, validatePack, validateStructure } from './validatePack';
import type {
  PackBackground,
  PackClass,
  PackFile,
  PackRollCondition,
  PackSkill,
  PackSpell,
  SubclassCasting,
} from '../models/ContentPack';

/**
 * The messages are the contract: the UI shows them, so they are pinned here.
 * Each test changes one field of one fixture; the builders below keep a test
 * reading as "a spell whose damage type is misspelled" rather than fourteen
 * lines of spell.
 */
describe('pack validation', () => {
  let port: NodeSqlitePort;
  let homebrewPackId: number;
  let srdPackId: number;

  /** The smallest thing that is still a pack file. */
  const aPackFile = (): PackFile => ({
    format: 'ember-codex.pack',
    formatVersion: 1,
    source: {
      key: 'my-homebrew',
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

  const aClass = (overrides: Partial<PackClass> = {}): PackClass => ({
    key: 'fighter',
    name: 'Fighter',
    hitDie: 10,
    spellcastingAbility: null,
    castingProgression: 'none',
    weaponCategories: [],
    features: [],
    slotRecovery: null,
    ...overrides,
  });

  const aBackground = (overrides: Partial<PackBackground> = {}): PackBackground => ({
    key: 'wayfarer',
    name: 'Wayfarer',
    abilities: ['DEX'],
    ...overrides,
  });

  const aSkill = (overrides: Partial<PackSkill> = {}): PackSkill => ({
    key: 'skyriding',
    name: 'Skyriding',
    ability: 'DEX',
    ...overrides,
  });

  /** Every problem validatePack found, or [] when it accepted the file. */
  const problemsFoundIn = async (file: unknown): Promise<string[]> => {
    try {
      await validatePack(port, file);
      return [];
    } catch (error) {
      expect(error).toBeInstanceOf(PackValidationError);
      return (error as PackValidationError).problems;
    }
  };

  beforeEach(async () => {
    port = new NodeSqlitePort();
    await port.open();
    await runMigrations(port, MIGRATIONS);

    await port.run(`INSERT INTO source (slug, name, version) VALUES ('my-homebrew', 'My Homebrew', '1.0')`);
    await port.run(`INSERT INTO source (slug, name, version) VALUES ('srd-5.2.1', 'SRD', '5.2.1')`);
    homebrewPackId = (await port.get<{ id: number }>(`SELECT id FROM source WHERE slug = 'my-homebrew'`))!.id;
    srdPackId = (await port.get<{ id: number }>(`SELECT id FROM source WHERE slug = 'srd-5.2.1'`))!.id;

    // Two rows the tests reference: one owned by this pack, one by another.
    await port.run(
      `INSERT INTO feat (source_id, slug, name, description, category_id)
       VALUES (?, 'alert', 'Alert', 'x', 2)`,
      [homebrewPackId],
    );
    await port.run(
      `INSERT INTO spell (source_id, slug, name, spell_level, school, casting_time, spell_range, duration)
       VALUES (?, 'fireball', 'Fireball', 3, 'evocation', '1 action', '150 feet', 'Instant')`,
      [srdPackId],
    );
  });

  afterEach(async () => {
    await port.close();
  });

  describe('phase 1, the shape of the file', () => {
    it('accepts a file that carries nothing but an envelope', () => {
      expect(() => validateStructure(aPackFile())).not.toThrow();
    });

    it('names a choice kind this build does not know, and keeps the file', () => {
      const file: PackFile = {
        ...aPackFile(),
        classes: [
          aClass({
            features: [
              {
                key: 'oathbinder-oath',
                name: 'Sacred Oath',
                description: '',
                level: 1,
                choices: [{ key: 'oath', kind: 'oracle', choose: 1 }],
              },
            ],
          }),
        ],
      };

      expect(packWarnings(file)).toContainEqual(
        expect.stringContaining('kind "oracle" is unknown'),
      );
    });

    it('says when a level repeats its prepared total', () => {
      const file: PackFile = {
        ...aPackFile(),
        classes: [
          aClass({
            preparedCounts: [
              { level: 1, maxPrepared: 4 },
              { level: 1, maxPrepared: 6 },
            ],
          }),
        ],
      };

      expect(packWarnings(file)).toContainEqual(
        expect.stringContaining('repeats level 1'),
      );
    });

    it('warns about a hit point bonus that is not a positive whole number', () => {
      const file: PackFile = {
        ...aPackFile(),
        effects: [{ key: 'toughness', name: 'Toughness', baseValue: 0, hpMaxPerLevel: 0 }],
      };

      expect(packWarnings(file)).toContainEqual(
        expect.stringContaining('effects[0].hpMaxPerLevel must be a whole number of at least 1'),
      );
    });

    it('names a malformed conditional roll modifier before the check fires', () => {
      const file: PackFile = {
        ...aPackFile(),
        effects: [
          {
            key: 'conditional',
            name: 'Conditional',
            baseValue: 0,
            rollModifiers: [
              {
                scope: 'ability_check',
                kind: 'proficiency',
                multiplier: { numerator: 0, denominator: 2 },
              },
              { scope: 'ability_check', kind: 'ability' },
              {
                scope: 'save',
                kind: 'flat',
                amount: 1,
                when: {
                  kind: 'ability_at_least',
                  ability: 'WIS',
                } as unknown as PackRollCondition,
              },
            ],
          },
        ],
      };

      const warnings = packWarnings(file);
      expect(warnings).toContainEqual(
        expect.stringContaining('effects[0].rollModifiers[0].multiplier'),
      );
      expect(warnings).toContainEqual(
        expect.stringContaining('effects[0].rollModifiers[1]: an ability basis'),
      );
      expect(warnings).toContainEqual(
        expect.stringContaining('effects[0].rollModifiers[2].when'),
      );
    });

    it('names an out-of-range resource table row and a negative floor', () => {
      const file: PackFile = {
        ...aPackFile(),
        classes: [
          aClass({
            features: [
              {
                key: 'focus',
                name: 'Focus',
                description: '',
                level: 1,
                resources: [
                  {
                    key: 'focus-points',
                    name: 'Focus Points',
                    max: [],
                    maxByLevel: [
                      { level: 0, max: 2 },
                      { level: 1, max: -1 },
                      { level: 1, max: 3 },
                    ],
                    minimum: -1,
                    recovery: [{ event: 'short_rest' }],
                  },
                ],
              },
            ],
          }),
        ],
      };

      const warnings = packWarnings(file);
      expect(warnings).toContainEqual(
        expect.stringContaining('maxByLevel[0].level must be between 1 and 20'),
      );
      expect(warnings).toContainEqual(
        expect.stringContaining('maxByLevel[1].max cannot be negative'),
      );
      expect(warnings).toContainEqual(
        expect.stringContaining('maxByLevel[2] repeats level 1'),
      );
      expect(warnings).toContainEqual(
        expect.stringContaining('.minimum cannot be negative'),
      );
    });

    it('keeps a recovery level inside the twenty levels', () => {
      const file: PackFile = {
        ...aPackFile(),
        classes: [
          aClass({
            features: [
              {
                key: 'focus',
                name: 'Focus',
                description: '',
                level: 1,
                resources: [
                  {
                    key: 'focus-points',
                    name: 'Focus Points',
                    max: [{ kind: 'constant', amount: 2 }],
                    recovery: [{ event: 'short_rest', fromLevel: 21 }],
                  },
                ],
              },
            ],
          }),
        ],
      };

      expect(packWarnings(file)).toContainEqual(
        expect.stringContaining('recovery[0].fromLevel must be between 1 and 20'),
      );
    });

    it('names rest dice that are not dice', () => {
      const file: PackFile = {
        ...aPackFile(),
        classes: [
          aClass({
            features: [
              {
                key: 'focus',
                name: 'Focus',
                description: '',
                level: 1,
                resources: [
                  {
                    key: 'focus-points',
                    name: 'Focus Points',
                    max: [{ kind: 'constant', amount: 1 }],
                    recovery: [
                      { event: 'long_rest', restDice: 'many' },
                      { event: 'short_rest', restDice: '1d4' },
                    ],
                  },
                ],
              },
            ],
          }),
        ],
      };

      const warnings = packWarnings(file);
      expect(warnings).toContainEqual(
        expect.stringContaining('recovery[0].restDice must be dice such as 1d4'),
      );
      expect(warnings).toContainEqual(
        expect.stringContaining('recovery[1].restDice only belongs to a long rest'),
      );
    });

    it('names an unknown subclass casting progression', () => {
      const file: PackFile = {
        ...aPackFile(),
        classes: [
          aClass({
            subclasses: [
              {
                key: 'oath',
                name: 'Oath',
                unlockLevel: 3,
                castingProgression: 'half',
              },
              {
                key: 'someone-else',
                name: 'Someone Else',
                unlockLevel: 3,
                castingProgression: 'quarter' as SubclassCasting,
              },
            ],
          }),
        ],
      };

      const warnings = packWarnings(file);
      expect(warnings).toContainEqual(
        expect.stringContaining('subclasses[1].castingProgression "quarter" is unknown'),
      );
      expect(warnings).not.toContainEqual(
        expect.stringContaining('subclasses[0].castingProgression'),
      );
    });

    it('warns about a speed shape the sheet would not apply', () => {
      const file: PackFile = {
        ...aPackFile(),
        effects: [
          {
            key: 'odd',
            name: 'Odd',
            baseValue: 0,
            speeds: [
              { kind: 'walk', speedDelta: 0, multiplier: 2 },
              { kind: 'fly', speedDelta: 0, multiplier: 2 },
              { kind: 'walk', speedDelta: 0, fixed: 30 },
            ],
          },
        ],
      };

      const warnings = packWarnings(file).filter((warning) => warning.includes('speeds['));

      expect(warnings).toEqual([
        expect.stringContaining('speeds[1].multiplier'),
        expect.stringContaining('speeds[2].fixed'),
      ]);
    });

    it('warns about a misspelled collection rather than dropping its contents', () => {
      const file = { ...aPackFile(), spellz: [] };
      const result = validateStructure(file);
      expect(result.warnings).toContain('ignored unknown top-level key "spellz"');
    });

    it('rejects a collection that is not an array', () => {
      const file = { ...aPackFile(), spells: {} };
      expect(() => validateStructure(file)).toThrow(/"spells" must be an array/);
    });

    it('rejects a format this build does not read', () => {
      const file = { ...aPackFile(), format: 'other.pack' };
      expect(() => validateStructure(file)).toThrow(/"format" must be "ember-codex.pack"/);
    });

    it('reads a newer formatVersion best-effort with a warning', () => {
      const file = { ...aPackFile(), formatVersion: 2 };
      const result = validateStructure(file);
      expect(result.warnings).toContainEqual(
        expect.stringContaining('formatVersion 2'),
      );
    });

    it('accepts premade recipes in the baseline version', () => {
      const file = {
        ...aPackFile(),
        premades: [
          {
            key: 'roadwarden',
            name: 'Roadwarden',
            class: 'fighter',
            species: 'human',
            background: 'wayfarer',
          },
        ],
      };
      expect(() => validateStructure(file)).not.toThrow();
    });

    it('rejects a pack with no key', () => {
      const file = { ...aPackFile(), source: { name: 'Nameless' } };
      expect(() => validateStructure(file)).toThrow(/"source.key" must be a non-empty string/);
    });

    it('accepts en and es source locales and rejects anything else', () => {
      const file = aPackFile();
      expect(() =>
        validateStructure({ ...file, source: { ...file.source, locale: 'es' } }),
      ).not.toThrow();
      expect(() =>
        validateStructure({ ...file, source: { ...file.source, locale: 'fr' } }),
      ).toThrow(/"source.locale" must be "en" or "es"/);
    });

    it('rejects null, which is not an object', () => {
      expect(() => validateStructure(null)).toThrow(/must be a JSON object/);
    });

    it('rejects an array, which is not an object either', () => {
      expect(() => validateStructure([])).toThrow(/must be a JSON object/);
    });
  });

  describe('phase 2, references that point nowhere', () => {
    it('accepts a file whose references all resolve', async () => {
      const file = {
        ...aPackFile(),
        backgrounds: [aBackground({ originFeats: ['alert'] })],
        classes: [
          aClass({
            spells: ['srd-5.2.1/fireball'],
            weaponCategories: ['martial_melee'],
            masteryRequirements: [
              { category: 'martial_melee', properties: ['finesse', 'light'] },
            ],
          }),
        ],
        feats: [{ key: 'alert', name: 'Alert', description: 'x', category: 'general' }],
      };
      expect(await problemsFoundIn(file)).toEqual([]);
    });

    it('rejects a mastery requirement for a category the class cannot master', async () => {
      const file = {
        ...aPackFile(),
        classes: [
          aClass({
            weaponCategories: ['martial_melee'],
            masteryRequirements: [
              { category: 'martial_ranged', properties: ['finesse'] },
            ],
          }),
        ],
      };
      expect(await problemsFoundIn(file)).toEqual([
        'classes[0].masteryRequirements[0].category "martial_ranged" is not in classes[0].weaponCategories',
      ]);
    });

    it('refuses limited uses with no maximum', async () => {
      const uses = (resource: object) => ({
        ...aPackFile(),
        classes: [
          aClass({
            resources: [
              { key: 'embers', name: 'Embers', recovery: [{ event: 'long_rest' }], ...resource },
            ] as PackClass['resources'],
          }),
        ],
      });
      const refused = 'classes[0].resources[0] needs a maximum number of uses';

      await expect(validatePack(port, uses({ max: [] }))).rejects.toThrow(refused);
      await expect(validatePack(port, uses({ max: [{ kind: 'manual' }] }))).rejects.toThrow(refused);
      await expect(
        validatePack(port, uses({ max: [], maxByLevel: [{ level: 1, max: 2 }] })),
      ).resolves.toBeDefined();
      await expect(
        validatePack(port, uses({ max: [{ kind: 'proficiency_bonus' }] })),
      ).resolves.toBeDefined();
    });

    it('accepts a premade that references local origin and class content', async () => {
      const file = {
        ...aPackFile(),
        species: [{ key: 'human', name: 'Human', size: 'medium', speed: 30 }],
        backgrounds: [aBackground()],
        classes: [aClass()],
        premades: [
          {
            key: 'roadwarden',
            name: 'Roadwarden',
            class: 'fighter',
            species: 'human',
            background: 'wayfarer',
          },
        ],
      };
      expect(await problemsFoundIn(file)).toEqual([]);
    });

    it('rejects a premade whose class is not in the pack or installed', async () => {
      const file = {
        ...aPackFile(),
        species: [{ key: 'human', name: 'Human', size: 'medium', speed: 30 }],
        backgrounds: [aBackground()],
        premades: [
          {
            key: 'roadwarden',
            name: 'Roadwarden',
            class: 'wizard',
            species: 'human',
            background: 'wayfarer',
          },
        ],
      };
      expect(await problemsFoundIn(file)).toEqual([
        'class "wizard" is referenced by premade "roadwarden" at premades[0].class but is not in this pack',
      ]);
    });

    it('accepts a multiclass prerequisite written as alternatives', async () => {
      const file = {
        ...aPackFile(),
        classes: [
          aClass({
            multiclassPrereqs: [
              { choose: 1, minScore: 13, from: ['STR', 'DEX'] },
            ],
          }),
        ],
      };
      expect(await problemsFoundIn(file)).toEqual([]);
    });

    it('rejects a multiclass group that asks for more abilities than it lists', async () => {
      const file = {
        ...aPackFile(),
        classes: [
          aClass({
            multiclassPrereqs: [
              { choose: 2, minScore: 13, from: ['STR'] },
            ],
          }),
        ],
      };
      expect(await problemsFoundIn(file)).toEqual([
        'classes[0].multiclassPrereqs[0].choose cannot require 2 of 1 abilities',
      ]);
    });

    it('does not resolve a bare key to the same pack row the file no longer declares', async () => {
      // The replace loop would delete that row, so a reference to it is a
      // dangling reference even though it is still in the database.
      const file = {
        ...aPackFile(),
        backgrounds: [aBackground({ originFeats: ['alert'] })],
      };
      expect(await problemsFoundIn(file)).toEqual([
        'feat "alert" is referenced by background "wayfarer" at backgrounds[0].originFeats[0] but is not in this pack',
      ]);
    });

    it('names the value, the referrer and the path when a spell names no such damage type', async () => {
      const file = {
        ...aPackFile(),
        spells: [
          aSpell({
            damageTypes: [{ damageType: 'fireblet', selection: 'fixed', delivery: 'cast' }],
          }),
        ],
      };
      expect(await problemsFoundIn(file)).toEqual([
        'fireblet is referenced by spell "searing-smite" at spells[0].damageTypes[0].damageType but is not a known damage type',
      ]);
    });

    it('names the pack when a reference points at one that was never imported', async () => {
      const file = { ...aPackFile(), classes: [aClass({ spells: ['srd-5.1/fireball'] })] };
      expect(await problemsFoundIn(file)).toEqual([
        'class "fighter" references "srd-5.1/fireball" but no pack "srd-5.1" is installed',
      ]);
    });

    it('checks the spell every cantrip damage row names', async () => {
      const file = {
        ...aPackFile(),
        classes: [
          aClass({ cantripDamageDice: [{ spell: 'fireblet', fromLevel: 1, dice: '1d8' }] }),
        ],
      };
      expect(await problemsFoundIn(file)).toEqual([
        'spell "fireblet" is referenced by class "fighter" at classes[0].cantripDamageDice[0].spell but is not in this pack',
      ]);
    });

    it('names the ability when a skill asks for one that does not exist', async () => {
      const file = { ...aPackFile(), skills: [aSkill({ ability: 'GRIT' as never })] };
      expect(await problemsFoundIn(file)).toEqual([
        'GRIT is referenced by skill "skyriding" at skills[0].ability but is not a known ability',
      ]);
    });

    it('checks references inside an item effect', async () => {
      const file = {
        ...aPackFile(),
        items: [
          {
            key: 'charm',
            name: 'Charm',
            weight: 0,
            costCp: 1,
            requiresAttunement: false,
            effects: [
              {
                key: 'charm-luck',
                name: 'Charm Luck',
                baseValue: 0,
                rollModifiers: [{ scope: 'nope', kind: 'flat', amount: 1 }],
              },
            ],
          },
        ],
      };
      expect(await problemsFoundIn(file)).toEqual([
        'nope is referenced by item "charm" at items[0].effects[0].rollModifiers[0].scope but is not a known roll scope',
      ]);
    });

    it('checks references inside a spell effect', async () => {
      const file = {
        ...aPackFile(),
        spells: [
          aSpell({
            effects: [
              {
                key: 'spell-glow',
                name: 'Spell Glow',
                baseValue: 0,
                rollModifiers: [{ scope: 'nope', kind: 'flat', amount: 1 }],
              },
            ],
          }),
        ],
      };
      expect(await problemsFoundIn(file)).toEqual([
        'nope is referenced by spell "searing-smite" at spells[0].effects[0].rollModifiers[0].scope but is not a known roll scope',
      ]);
    });

    it('checks the weapon properties, languages and conditions an effect names', async () => {
      const file = {
        ...aPackFile(),
        effects: [
          {
            key: 'ward',
            name: 'Ward',
            baseValue: 0,
            weaponProperties: ['nope' as never],
            languages: ['nowhere'],
            conditionModifiers: [{ condition: 'no-such-condition', relation: 'immune' }],
          },
        ],
      };
      const problems = await problemsFoundIn(file);
      expect(problems).toHaveLength(3);
      expect(problems).toContain(
        'nope is referenced by effect "ward" at effects[0].weaponProperties[0] but is not a known weapon property',
      );
      expect(problems).toContain(
        'language "nowhere" is referenced by effect "ward" at effects[0].languages[0] but is not in this pack',
      );
      expect(problems).toContain(
        'condition "no-such-condition" is referenced by effect "ward" at effects[0].conditionModifiers[0].condition but is not in this pack',
      );
    });

    it('checks the damage type inside a feature damage modifier', async () => {
      const file = {
        ...aPackFile(),
        classes: [
          aClass({
            features: [
              {
                key: 'ember-skin',
                name: 'Ember Skin',
                description: 'x',
                level: null,
                damageModifiers: [{ damageType: 'fireblet', relation: 'resistant' }],
              },
            ],
          }),
        ],
      };
      expect(await problemsFoundIn(file)).toEqual([
        'fireblet is referenced by feature "ember-skin" at classes[0].features[0].damageModifiers[0].damageType but is not a known damage type',
      ]);
    });

    it('checks the damage type inside a spell damage modifier', async () => {
      const file = {
        ...aPackFile(),
        spells: [aSpell({ damageModifiers: [{ damageType: 'fireblet', relation: 'resistant' }] })],
      };
      expect(await problemsFoundIn(file)).toEqual([
        'fireblet is referenced by spell "searing-smite" at spells[0].damageModifiers[0].damageType but is not a known damage type',
      ]);
    });

    it('reports every dangling reference, not just the first', async () => {
      const file = {
        ...aPackFile(),
        backgrounds: [
          aBackground({ key: 'a', name: 'A', originFeats: ['nope'] }),
          aBackground({ key: 'b', name: 'B', originFeats: ['also-nope'] }),
        ],
      };
      const problems = await problemsFoundIn(file);
      expect(problems).toHaveLength(2);
      expect(problems).toContain('feat "nope" is referenced by background "a" at backgrounds[0].originFeats[0] but is not in this pack');
      expect(problems).toContain('feat "also-nope" is referenced by background "b" at backgrounds[1].originFeats[0] but is not in this pack');
    });

    it('puts every problem under one error rather than one error each', async () => {
      const file = {
        ...aPackFile(),
        backgrounds: [
          aBackground({ key: 'a', name: 'A', abilities: ['GRIT' as never], originFeats: ['nope'] }),
          aBackground({ key: 'b', name: 'B', originFeats: ['also-nope'] }),
        ],
      };
      await expect(validatePack(port, file)).rejects.toThrow(/3 problems/);
    });
  });

  describe('a pack may add vocabulary, but not redefine it', () => {
    it('accepts a skill the app has never heard of', async () => {
      const file = { ...aPackFile(), skills: [aSkill()] };
      expect(await problemsFoundIn(file)).toEqual([]);
    });

    it('rejects a condition that already exists as global vocabulary', async () => {
      // `poisoned` is seeded. A pack claiming it as its own is the split-state
      // bug, so the file is refused before anything is written.
      const file = { ...aPackFile(), conditions: [{ key: 'poisoned', name: 'Poisoned' }] };
      expect(await problemsFoundIn(file)).toEqual([
        'condition "poisoned" already exists as global vocabulary — reference it rather than redefining it',
      ]);
    });

    it('rejects a skill that already exists as global vocabulary', async () => {
      await port.run(`INSERT INTO skill (slug, name, ability_id) VALUES ('acrobatics', 'Acrobatics', 2)`);
      const file = { ...aPackFile(), skills: [aSkill({ key: 'acrobatics', name: 'Acrobatics' })] };
      expect(await problemsFoundIn(file)).toEqual([
        'skill "acrobatics" already exists as global vocabulary — reference it rather than redefining it',
      ]);
    });
  });

  describe('the language of a diagnostic', () => {
    it('reports a shape problem in Spanish, as a sentence rather than a key', () => {
      expect(() => validateStructure([], serverTranslator('es'))).toThrow(
        /un archivo de paquete debe ser un objeto JSON, se recibió un array/,
      );
    });

    it('reports a missing reference in Spanish and leaves the path and the value alone', async () => {
      const file = {
        ...aPackFile(),
        spells: [
          aSpell({
            damageTypes: [{ damageType: 'fireblet', selection: 'fixed', delivery: 'cast' }],
          }),
        ],
      };
      await expect(validatePack(port, file, serverTranslator('es'))).rejects.toMatchObject({
        problems: [
          '"fireblet" no es un valor conocido de tipo de daño: lo usa conjuro "searing-smite" en spells[0].damageTypes[0].damageType',
        ],
      });
    });

    it('reports a warning in Spanish too, since the success report shows it', () => {
      const file: PackFile = {
        ...aPackFile(),
        backgrounds: [aBackground({ toolChoice: { from: [], choose: 1 } })],
      };
      expect(packWarnings(file, serverTranslator('es'))).toContain(
        'backgrounds[0].toolChoice no tiene ninguna reserva; el trasfondo no concede elección de herramienta',
      );
    });
  });
  describe('a feature that replaces another', () => {
    const aFeature = (key: string, level: number, replaces?: string) => ({
      key,
      name: key,
      description: 'x',
      level,
      ...(replaces === undefined ? {} : { replaces }),
    });

    const aHero = (features: ReturnType<typeof aFeature>[], recommendedLevel?: number) => ({
      key: 'hero',
      name: 'Hero',
      unlockLevel: 1,
      ...(recommendedLevel === undefined ? {} : { recommendedLevel }),
      features,
    });

    const fighterWith = (heroFeatures: ReturnType<typeof aFeature>[], recommendedLevel?: number) => ({
      ...aPackFile(),
      classes: [
        aClass({
          features: [aFeature('second-wind', 1), aFeature('action-surge', 2)],
          subclasses: [aHero(heroFeatures, recommendedLevel)],
        }),
      ],
    });

    it('accepts a class feature of the subclass class', async () => {
      const file = fighterWith([aFeature('heroic-stand', 1, 'second-wind')], 3);

      expect(await problemsFoundIn(file)).toEqual([]);
    });

    it('refuses a class feature that names a replaced feature', async () => {
      const file = {
        ...aPackFile(),
        classes: [aClass({ features: [aFeature('second-wind', 1), aFeature('rally', 1, 'second-wind')] })],
      };

      expect(await problemsFoundIn(file)).toEqual([
        'classes[0].features[1] "rally": only a subclass feature can replace a feature',
      ]);
    });

    it('refuses a feature of another class', async () => {
      const file = fighterWith([aFeature('heroic-stand', 1, 'rage')]);
      file.classes.push(aClass({ key: 'barbarian', name: 'Barbarian', features: [aFeature('rage', 1)] }));

      expect(await problemsFoundIn(file)).toEqual([
        'classes[0].subclasses[0].features[0] "heroic-stand": "rage" is not a feature of the class Fighter',
      ]);
    });

    it('refuses a species feature declared in the same file', async () => {
      const file = {
        ...fighterWith([aFeature('heroic-stand', 1, 'keen-senses')]),
        species: [{ key: 'elf', name: 'Elf', features: [aFeature('keen-senses', 1)] }],
      };

      expect(await problemsFoundIn(file as never)).toEqual([
        'classes[0].subclasses[0].features[0] "heroic-stand": "keen-senses" is not a feature of the class Fighter',
      ]);
    });

    it('refuses an option that names a replaced feature', async () => {
      const heroic = { ...aFeature('heroic-stand', 1), options: [aFeature('rune', 1, 'second-wind')] };
      const file = fighterWith([heroic]);

      expect(await problemsFoundIn(file as never)).toEqual([
        'classes[0].subclasses[0].features[0].options[0] "rune": only a subclass feature can replace a feature',
      ]);
    });

    it('accepts a subclass feature that expands a class feature gained earlier or later', async () => {
      const expanding = (target: string) => ({ ...aFeature('heroic-stand', 1), expands: target });

      expect(await problemsFoundIn(fighterWith([expanding('second-wind')]))).toEqual([]);
      expect(await problemsFoundIn(fighterWith([expanding('action-surge')] as never))).toEqual([]);
    });

    it('refuses an expansion of a feature of another class or of itself', async () => {
      const other = fighterWith([{ ...aFeature('heroic-stand', 1), expands: 'rage' }] as never);
      other.classes.push(aClass({ key: 'barbarian', name: 'Barbarian', features: [aFeature('rage', 1)] }));
      const itself = fighterWith([{ ...aFeature('heroic-stand', 1), expands: 'heroic-stand' }] as never);

      expect(await problemsFoundIn(other)).toEqual([
        'classes[0].subclasses[0].features[0] "heroic-stand": "rage" is not a feature of the class Fighter',
      ]);
      expect(await problemsFoundIn(itself)).toEqual([
        'classes[0].subclasses[0].features[0] "heroic-stand": a feature cannot expand itself',
      ]);
    });

    it('refuses a class feature that names an expanded feature', async () => {
      const file = {
        ...aPackFile(),
        classes: [aClass({ features: [aFeature('second-wind', 1), { ...aFeature('rally', 1), expands: 'second-wind' }] })],
      };

      expect(await problemsFoundIn(file as never)).toEqual([
        'classes[0].features[1] "rally": only a subclass feature can expand a feature',
      ]);
    });

    it('refuses a feature gained after the one that replaces it', async () => {
      const file = fighterWith([aFeature('heroic-stand', 1, 'action-surge')]);

      expect(await problemsFoundIn(file)).toEqual([
        'classes[0].subclasses[0].features[0] "heroic-stand": "action-surge" is gained at level 2, after level 1',
      ]);
    });

    it('refuses a feature that replaces itself', async () => {
      const file = fighterWith([aFeature('heroic-stand', 1, 'heroic-stand')]);

      expect(await problemsFoundIn(file)).toEqual([
        'classes[0].subclasses[0].features[0] "heroic-stand": a feature cannot replace itself',
      ]);
    });

    it('refuses a feature nobody declares', async () => {
      const file = fighterWith([aFeature('heroic-stand', 1, 'no-such-feature')]);

      const problems = await problemsFoundIn(file);

      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain('no-such-feature');
    });

    it('accepts a feature of a class another installed pack declares', async () => {
      await port.run(
        `INSERT INTO class (source_id, slug, name, hit_die, casting_progression) VALUES (?, 'paladin', 'Paladin', 10, 'half')`,
        [srdPackId],
      );
      await port.run(
        `INSERT INTO feature (source_id, slug, name, description, level, class_id)
         VALUES (?, 'lay-on-hands', 'Lay On Hands', 'x', 1, (SELECT id FROM class WHERE slug = 'paladin'))`,
        [srdPackId],
      );
      const file = {
        ...aPackFile(),
        subclasses: [
          { class: 'srd-5.2.1/paladin', ...aHero([aFeature('death-coil', 1, 'srd-5.2.1/lay-on-hands')], 3) },
        ],
      };

      expect(await problemsFoundIn(file)).toEqual([]);
    });

    describe('a feature added to a subclass another pack declares', () => {
      const installHero = async () => {
        await port.run(
          `INSERT INTO class (source_id, slug, name, hit_die, casting_progression) VALUES (?, 'ranger', 'Ranger', 10, 'half')`,
          [srdPackId],
        );
        await port.run(
          `INSERT INTO class (source_id, slug, name, hit_die, casting_progression) VALUES (?, 'rogue', 'Rogue', 8, 'none')`,
          [srdPackId],
        );
        await port.run(
          `INSERT INTO feature (source_id, slug, name, description, level, class_id)
           VALUES (?, 'roving', 'Roving', 'x', 6, (SELECT id FROM class WHERE slug = 'ranger'))`,
          [srdPackId],
        );
        await port.run(
          `INSERT INTO feature (source_id, slug, name, description, level, class_id)
           VALUES (?, 'cunning-action', 'Cunning Action', 'x', 2, (SELECT id FROM class WHERE slug = 'rogue'))`,
          [srdPackId],
        );
        await port.run(
          `INSERT INTO subclass (source_id, slug, name, class_id, unlock_level)
           VALUES (?, 'beast-master', 'Beast Master', (SELECT id FROM class WHERE slug = 'ranger'), 3)`,
          [srdPackId],
        );
      };
      const extending = (subclass: string, features: ReturnType<typeof aFeature>[]) => ({
        ...aPackFile(),
        subclassFeatures: [{ subclass, features }],
      });

      it('accepts a replacement of a feature of the subclass class gained no earlier', async () => {
        await installHero();
        const file = extending('srd-5.2.1/beast-master', [aFeature('pet-specialization', 6, 'srd-5.2.1/roving')]);

        expect(await problemsFoundIn(file)).toEqual([]);
      });

      it('refuses a subclass nobody declares', async () => {
        const problems = await problemsFoundIn(extending('srd-5.2.1/no-such', [aFeature('pet-specialization', 6)]));

        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain('no-such');
      });

      it('refuses a replacement of a feature of another class', async () => {
        await installHero();
        const file = extending('srd-5.2.1/beast-master', [aFeature('pet-specialization', 6, 'srd-5.2.1/cunning-action')]);

        expect(await problemsFoundIn(file)).toEqual([
          'subclassFeatures[0].features[0] "pet-specialization": "srd-5.2.1/cunning-action" is not a feature of the class srd-5.2.1/ranger',
        ]);
      });
    });

    it('refuses a feature of another pack that belongs to a different class', async () => {
      await port.run(
        `INSERT INTO class (source_id, slug, name, hit_die, casting_progression) VALUES (?, 'paladin', 'Paladin', 10, 'half')`,
        [srdPackId],
      );
      await port.run(
        `INSERT INTO class (source_id, slug, name, hit_die, casting_progression) VALUES (?, 'ranger', 'Ranger', 10, 'half')`,
        [srdPackId],
      );
      await port.run(
        `INSERT INTO feature (source_id, slug, name, description, level, class_id)
         VALUES (?, 'favoured-enemy', 'Favoured Enemy', 'x', 1, (SELECT id FROM class WHERE slug = 'ranger'))`,
        [srdPackId],
      );
      const file = {
        ...aPackFile(),
        subclasses: [
          { class: 'srd-5.2.1/paladin', ...aHero([aFeature('death-coil', 1, 'srd-5.2.1/favoured-enemy')]) },
        ],
      };

      expect(await problemsFoundIn(file)).toEqual([
        'subclasses[0].features[0] "death-coil": "srd-5.2.1/favoured-enemy" is not a feature of the class srd-5.2.1/paladin',
      ]);
    });

    it.each([0, 21, 2.5])('refuses a recommended level of %s', async (level) => {
      const file = fighterWith([aFeature('heroic-stand', 1)], level);

      expect(await problemsFoundIn(file)).toEqual([
        'classes[0].subclasses[0].recommendedLevel must be a whole number from 1 to 20',
      ]);
    });
  });
});