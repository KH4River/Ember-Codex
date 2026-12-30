import { runMigrations } from '../migrate';
import { MIGRATIONS } from '../migrations.generated';
import { FIXTURE_SQL } from '../../testing/pack-fixture';
import { NodeSqlitePort } from '../../testing/node-sqlite.port';
import {
  getSpeciesDetail,
  listClassOptions,
  listClasses,
  listCreationContent,
  listOrigins,
  listPremades,
} from './creation-choices';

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

  it('carries a feat choice into the creation content', async () => {
    await port.exec(`
      INSERT INTO feat_choice
        (feat_id, choice_key, kind, choose, ability_bonus, ability_max)
      VALUES ((SELECT id FROM feat WHERE slug = 'alert'), 'ability', 'ability', 1, 1, 20);
      INSERT INTO feat_choice_option (choice_id, option_no, ability_id)
      VALUES ((SELECT id FROM feat_choice WHERE choice_key = 'ability'), 1,
              (SELECT id FROM ability WHERE code = 'DEX'));
    `);

    const content = await listCreationContent(port);
    const alert = content.feats?.find((feat) => feat.ref === 'my-homebrew/alert');

    expect(alert?.choices).toEqual([
      {
        key: 'ability',
        kind: 'ability',
        choose: 1,
        counts: [],
        options: [{ kind: 'ability', ref: 'DEX', name: 'DEX', description: null, text: null }],
        pool: null,
        minSpellLevel: null,
        maxSpellLevel: null,
        abilityBonus: 1,
        abilityMax: 20,
        countBasis: 'level',
        ritualOnly: false,
        change: null,
      },
    ]);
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

  it('orders a picker by the name it shows, not by the slug', async () => {
    const source = await port.get<{ id: number }>(
      `SELECT id FROM source WHERE slug = 'my-homebrew'`,
    );
    if (source === undefined) throw new Error('the fixture source is missing');
    await port.run(
      `INSERT INTO species (source_id, slug, name, size, speed)
       VALUES (?, 'a-zebra', 'Zebra', 'medium', 30)`,
      [source.id],
    );
    await port.run(
      `INSERT INTO species (source_id, slug, name, size, speed)
       VALUES (?, 'z-aasimar', 'Aasimar', 'medium', 30)`,
      [source.id],
    );

    const origins = await listOrigins(port);

    expect(origins.species.map((entry) => entry.name)).toEqual([
      'Aasimar',
      'Elf',
      'Human',
      'Zebra',
    ]);
  });

  it('reads a premade recipe with its targets and display names', async () => {
    expect(await listPremades(port)).toEqual([
      {
        ref: 'my-homebrew/roadwarden',
        name: 'Roadwarden',
        description: 'A fighter who learned to keep a caravan safe.',
        class: 'my-homebrew/fighter',
        className: 'Fighter',
        species: 'my-homebrew/human',
        speciesName: 'Human',
        variant: null,
        variantName: null,
        background: 'my-homebrew/wayfarer',
        backgroundName: 'Wayfarer',
      },
    ]);
  });

  it('carries a subclass recommended level and the feature it replaces', async () => {
    await port.exec(`
      UPDATE subclass SET recommended_level = 3 WHERE slug = 'champion';
      INSERT INTO feature (source_id, slug, name, description, level, subclass_id, replaces_feature_id)
      VALUES ((SELECT id FROM source WHERE slug = 'my-homebrew'), 'heroic-stand', 'Heroic Stand',
              'Stand fast.', 1, (SELECT id FROM subclass WHERE slug = 'champion'),
              (SELECT id FROM feature WHERE slug = 'second-wind'));
    `);

    const fighter = (await listClasses(port)).find((entry) => entry.ref === 'my-homebrew/fighter');
    const champion = fighter?.subclasses.find((entry) => entry.ref === 'my-homebrew/champion');

    expect(champion?.recommendedLevel).toBe(3);
    expect(champion?.features?.find((entry) => entry.ref === 'my-homebrew/heroic-stand')?.replaces)
      .toBe('my-homebrew/second-wind');
    expect(fighter?.features?.find((entry) => entry.ref === 'my-homebrew/second-wind')?.replaces)
      .toBeUndefined();
  });

  it('nests each subclass under the class that owns it', async () => {
    const classes = await listClasses(port);

    expect(classes.map((entry) => entry.ref)).toEqual([
      'my-homebrew/fighter',
      'my-homebrew/rogue',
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
        grantedSpells: [],
        spellcastingAbility: null,
        cantripCounts: [],
        preparedCounts: [],
        spellSlots: [],
        spells: [],
        armourTypes: ['heavy'],
        castingProgression: 'none',
        features: [
          {
            ref: 'my-homebrew/improved-critical',
            name: 'Improved Critical',
            description: 'Your weapon attacks score a critical hit on a roll of 19 or 20.',
            level: 3,
            grantedSpells: [],
            choices: [],
            armourTypes: [],
            weaponCategories: [],
            options: [],
          },
        ],
      },
    ]);
    expect(classes[1].subclasses).toEqual([]);
  });

  it('reads a spell a subclass feature grants', async () => {
    await port.exec(`
      INSERT INTO granted_spell (feature_id, spell_id, grant_level, replaceable) VALUES
        ((SELECT id FROM feature WHERE slug = 'improved-critical'),
         (SELECT id FROM spell WHERE slug = 'word-of-light'), 3, 0);
    `);

    const classes = await listClasses(port);
    const champion = classes[0].subclasses[0];

    expect(champion.grantedSpells).toEqual([
      {
        spell: 'my-homebrew/word-of-light',
        name: 'Word of Light',
        grantLevel: 3,
        replaceable: false,
      },
    ]);
  });

  it('reads a subclass that casts on its own', async () => {
    await port.exec(`
      UPDATE subclass
         SET spellcasting_ability_id = (SELECT id FROM ability WHERE code = 'INT')
       WHERE slug = 'champion';
      INSERT INTO subclass_cantrip_count (subclass_id, class_level, cantrips)
        VALUES ((SELECT id FROM subclass WHERE slug = 'champion'), 3, 2);
      INSERT INTO subclass_prepared_count
        (subclass_id, class_level, max_prepared)
        VALUES ((SELECT id FROM subclass WHERE slug = 'champion'), 3, 3);
      INSERT INTO subclass_spell_slot
        (subclass_id, class_level, slot_level, slot_count)
        VALUES ((SELECT id FROM subclass WHERE slug = 'champion'), 3, 1, 2);
      INSERT INTO subclass_spell (subclass_id, spell_id)
        VALUES ((SELECT id FROM subclass WHERE slug = 'champion'),
                (SELECT id FROM spell WHERE slug = 'word-of-light'));
    `);

    const champion = (await listClasses(port))[0].subclasses[0];

    expect(champion.spellcastingAbility).toBe('INT');
    expect(champion.cantripCounts).toEqual([{ level: 3, count: 2 }]);
    expect(champion.preparedCounts).toEqual([{ level: 3, maxPrepared: 3 }]);
    expect(champion.spellSlots).toEqual([{ level: 3, slotLevel: 1, count: 2 }]);
    expect(champion.spells.map((spell) => spell.ref)).toEqual([
      'my-homebrew/word-of-light',
    ]);
  });

  it('reads a class multiclass gate as groups of alternatives', async () => {
    const classes = await listClasses(port);
    const fighter = classes.find((entry) => entry.ref === 'my-homebrew/fighter');
    const starPriest = classes.find((entry) => entry.ref === 'my-homebrew/star-priest');

    expect(fighter?.multiclassPrereqs).toEqual([
      { choose: 1, minScore: 13, from: ['STR', 'DEX'] },
    ]);
    expect(starPriest?.multiclassPrereqs).toEqual([
      { choose: 1, minScore: 13, from: ['WIS'] },
    ]);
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
        name: 'Wayfarer',
        abilities: ['DEX', 'CON', 'WIS'],
        originFeats: [
          {
            ref: 'my-homebrew/alert',
            name: 'Alert',
            description: 'Always on the lookout for danger.',
          },
        ],
        skills: [{ ref: 'my-homebrew/skyriding', name: 'Skyriding' }],
        tools: [{ ref: 'my-homebrew/smiths-tools', name: "Smith's Tools" }],
        toolChoice: null,
        features: [
          {
            ref: 'my-homebrew/roadwise',
            name: 'Roadwise',
            description: 'You gain a knack for reading roads and maps.',
            level: null,
            grantedSpells: [],
            choices: [],
            armourTypes: [],
            weaponCategories: [],
            options: [],
          },
        ],
        languages: [],
      },
    ]);
  });

  it('reads class progression as data, not special cases', async () => {
    const classes = await listClasses(port);
    const fighter = classes.find((entry) => entry.ref === 'my-homebrew/fighter');
    const starPriest = classes.find((entry) => entry.ref === 'my-homebrew/star-priest');

    if (fighter === undefined || starPriest === undefined) {
      throw new Error('the fixture must provide Fighter and Star Priest');
    }

    expect(fighter.grantSlots).toEqual([
      { level: 1, kind: 'fighting_style', opens: 1 },
      { level: 1, kind: 'weapon_mastery', opens: 3 },
      { level: 4, kind: 'asi_or_feat', opens: 1 },
    ]);
    expect(fighter.cantripCounts).toEqual([]);
    expect(fighter.preparedCounts).toEqual([]);
    expect(fighter.spellSlots).toEqual([]);
    expect(fighter.slotRecovery).toBeNull();
    expect(fighter.masteryCategories).toEqual(['martial_melee', 'simple_melee']);
    expect(fighter.armourTypes).toEqual(['heavy', 'light', 'medium', 'shield']);
    expect(fighter.spellcastingAbility).toBeNull();
    expect(fighter.castingProgression).toBe('none');

    expect(starPriest.grantSlots).toEqual([]);
    expect(starPriest.cantripCounts).toEqual([
      { level: 1, count: 3 },
      { level: 10, count: 4 },
    ]);
    expect(starPriest.preparedCounts).toEqual([
      { level: 1, maxPrepared: 4 },
      { level: 3, maxPrepared: 6 },
    ]);
    expect(starPriest.spellSlots).toEqual([
      { level: 1, slotLevel: 1, count: 4 },
      { level: 1, slotLevel: 2, count: 2 },
      { level: 3, slotLevel: 2, count: 3 },
    ]);
    expect(starPriest.slotRecovery).toBe('long_rest');
    expect(starPriest.masteryCategories).toEqual([]);
    expect(starPriest.armourTypes).toEqual([]);
    expect(starPriest.spellcastingAbility).toBe('WIS');
    expect(starPriest.castingProgression).toBe('full');
  });

  it('scopes a class to its own spells and mastery-eligible weapons', async () => {
    const fighter = await listClassOptions(port, 'my-homebrew/fighter');

    expect(fighter.feats).toEqual([
      {
        ref: 'my-homebrew/alert',
        name: 'Alert',
        description: 'Always on the lookout for danger.',
        category: 'general',
        prerequisites: [{ ability: 'DEX', minScore: 13 }],
        minLevel: null,
        repeatable: false,
        featurePrereqs: [],
        prereqText: null,
      },
      {
        ref: 'my-homebrew/ember-brand',
        name: 'Ember Brand',
        description: 'Your strikes leave burning marks.',
        category: 'general',
        prerequisites: [],
        minLevel: null,
        repeatable: false,
        featurePrereqs: [],
        prereqText: null,
      },
    ]);
    expect(fighter.spells).toEqual([]);
    expect(fighter.invocations).toEqual([]);
    expect(fighter.weapons).toEqual([
      {
        ref: 'my-homebrew/longsword',
        name: 'Longsword',
        category: 'martial_melee',
        damageDice: '1d8',
        damageType: 'slashing',
        properties: ['versatile'],
        mastery: 'sap',
      },
      {
        ref: 'my-homebrew/rapier',
        name: 'Rapier',
        category: 'martial_melee',
        damageDice: '1d8',
        damageType: 'piercing',
        properties: ['finesse'],
        mastery: 'vex',
      },
    ]);

    const starPriest = await listClassOptions(port, 'my-homebrew/star-priest');
    expect(starPriest.spells.map((spell) => [spell.ref, spell.level])).toEqual([
      ['my-homebrew/word-of-light', 0],
      ['my-homebrew/guiding-bolt', 1],
      ['srd-lite/fireball', 3],
      ['my-homebrew/starfall', 5],
    ]);
    expect(starPriest.spells[2]).toEqual({
      ref: 'srd-lite/fireball',
      name: 'Fireball',
      level: 3,
      school: 'evocation',
      ritual: false,
      concentration: false,
      castingTime: '1 action',
      range: '150 feet',
      duration: 'Instantaneous',
      components: 'V, S',
      description: null,
      dealsDamage: false,
      attackRoll: false,
    });
    expect(starPriest.weapons).toEqual([]);
    expect(starPriest.invocations).toEqual([]);
  });

  it('applies a mastery property requirement to a category', async () => {
    const rogue = await listClassOptions(port, 'my-homebrew/rogue');

    expect(rogue.weapons.map((weapon) => weapon.ref)).toEqual([
      'my-homebrew/rapier',
      'my-homebrew/shortbow',
    ]);
  });

  it('offers kinds of weapon, not magic ones', async () => {
    await port.exec("UPDATE item SET is_magical_item = 1 WHERE slug = 'rapier'");

    const fighter = await listClassOptions(port, 'my-homebrew/fighter');

    expect(fighter.weapons.map((weapon) => weapon.ref)).toEqual([
      'my-homebrew/longsword',
    ]);
  });

  it('returns no options for a class reference the library does not have', async () => {
    expect(await listClassOptions(port, 'missing-pack/fighter')).toEqual({
      feats: [],
      spells: [],
      weapons: [],
      invocations: [],
    });
  });

  it('reads the hit points a trait adds for each level', async () => {
    await port.exec(
      `INSERT INTO effect (source_id, slug, name)
       VALUES ((SELECT id FROM source WHERE slug = 'my-homebrew'), 'elf-toughness', 'Toughness')`,
    );
    await port.exec(
      `INSERT INTO effect_hp_max (effect_id, per_level)
       VALUES ((SELECT id FROM effect WHERE slug = 'elf-toughness'), 1)`,
    );
    await port.exec(
      `INSERT INTO feature_effect (feature_id, effect_id)
       VALUES ((SELECT id FROM feature WHERE slug = 'elf-darkvision'),
               (SELECT id FROM effect WHERE slug = 'elf-toughness'))`,
    );

    const elf = await getSpeciesDetail(port, 'my-homebrew/elf');

    expect(elf?.features[0]?.hpPerLevel).toBe(1);
  });

  it('reads the hit points a feat and an equipped item add for each level', async () => {
    await port.exec(
      `INSERT INTO effect (source_id, slug, name) VALUES
         ((SELECT id FROM source WHERE slug = 'my-homebrew'), 'tough-hp', 'Tough'),
         ((SELECT id FROM source WHERE slug = 'my-homebrew'), 'shirt-hp', 'Shirt');
       INSERT INTO effect_hp_max (effect_id, per_level) VALUES
         ((SELECT id FROM effect WHERE slug = 'tough-hp'), 2),
         ((SELECT id FROM effect WHERE slug = 'shirt-hp'), 1);
       INSERT INTO feat_effect (feat_id, effect_id)
       VALUES ((SELECT id FROM feat WHERE slug = 'alert'),
               (SELECT id FROM effect WHERE slug = 'tough-hp'));
       INSERT INTO item_effect (item_id, effect_id)
       VALUES ((SELECT id FROM item WHERE slug = 'chain-shirt'),
               (SELECT id FROM effect WHERE slug = 'shirt-hp'))`,
    );

    const content = await listCreationContent(port);

    expect(content.feats?.find((feat) => feat.ref === 'my-homebrew/alert')?.hpPerLevel).toBe(2);
    expect(content.feats?.find((feat) => feat.ref === 'my-homebrew/ember-brand')?.hpPerLevel).toBe(
      undefined,
    );
    expect(content.items.find((item) => item.ref === 'my-homebrew/chain-shirt')?.hpPerLevel).toBe(1);
  });

  it('reads a species with its traits, variants and granted spells', async () => {
    const elf = await getSpeciesDetail(port, 'my-homebrew/elf');

    expect(elf).toEqual({
      ref: 'my-homebrew/elf',
      name: 'Elf',
      size: 'medium',
      speed: 30,
      features: [
        {
          ref: 'my-homebrew/elf-darkvision',
          name: 'Darkvision',
          description: 'You can see in dim light within 60 feet as if it were bright light.',
          level: null,
          grantedSpells: [],
          choices: [],
          armourTypes: [],
          weaponCategories: [],
          options: [],
        },
      ],
      languages: [],
      variants: [
        {
          ref: 'my-homebrew/high-elf',
          name: 'High Elf',
          kind: 'lineage',
          features: [
            {
              ref: 'my-homebrew/trance',
              name: 'Trance',
              description: 'You do not need to sleep.',
              level: null,
              grantedSpells: [],
              choices: [],
              armourTypes: [],
              weaponCategories: [],
              options: [],
            },
          ],
        },
      ],
    });
  });

  it('reads a feature-granted spell and the language its effect carries', async () => {
    await port.exec(`
      INSERT INTO effect (source_id, slug, name, base_value) VALUES
        ((SELECT id FROM source WHERE slug = 'my-homebrew'), 'elf-language', 'Elf Language', 0);
      INSERT INTO effect_language (effect_id, language_id) VALUES
        ((SELECT id FROM effect WHERE slug = 'elf-language'),
         (SELECT id FROM language WHERE slug = 'old-tongue'));
      INSERT INTO feature_effect (feature_id, effect_id) VALUES
        ((SELECT id FROM feature WHERE slug = 'elf-darkvision'),
         (SELECT id FROM effect WHERE slug = 'elf-language'));
      INSERT INTO granted_spell (feature_id, spell_id, grant_level, replaceable) VALUES
        ((SELECT id FROM feature WHERE slug = 'trance'),
         (SELECT id FROM spell WHERE slug = 'word-of-light'), NULL, 1);
    `);

    const elf = await getSpeciesDetail(port, 'my-homebrew/elf');

    expect(elf?.languages).toEqual([{ ref: 'my-homebrew/old-tongue', name: 'Old Tongue' }]);
    expect(elf?.variants[0].features[0].grantedSpells).toEqual([
      {
        spell: 'my-homebrew/word-of-light',
        name: 'Word of Light',
        grantLevel: null,
        replaceable: true,
      },
    ]);
  });

  it('returns null when the species reference does not resolve', async () => {
    expect(await getSpeciesDetail(port, 'missing-pack/elf')).toBeNull();
  });

  it('lists Origin-category feats as the open background pool', async () => {
    await port.exec(`
      INSERT INTO feat (source_id, slug, name, description, category_id) VALUES
        ((SELECT id FROM source WHERE slug = 'my-homebrew'), 'lucky', 'Lucky', 'x',
         (SELECT id FROM feat_category WHERE code = 'origin'));
    `);

    const content = await listCreationContent(port);

    expect(content.originFeats).toEqual([
      { ref: 'my-homebrew/lucky', name: 'Lucky', description: 'x' },
    ]);
  });

  it('flags the items that are ammunition', async () => {
    const content = await listCreationContent(port);
    const flagged = content.items.filter((item) => item.ammunition).map((item) => item.ref);

    expect(flagged).toEqual(['my-homebrew/arrow']);
  });

  it('reads weapon and armour rows as item detail', async () => {
    const content = await listCreationContent(port);

    expect(content.items.find((item) => item.ref === 'my-homebrew/longsword')).toEqual({
      ref: 'my-homebrew/longsword',
      name: 'Longsword',
      weight: 3,
      costCp: 1500,
      requiresAttunement: false,
      ammunition: false,
      description: null,
      weapon: {
        ref: 'my-homebrew/longsword',
        name: 'Longsword',
        category: 'martial_melee',
        damageDice: '1d8',
        damageType: 'slashing',
        properties: ['versatile'],
        mastery: 'sap',
      },
      armour: null,
    });
    expect(content.items.find((item) => item.ref === 'my-homebrew/chain-shirt')).toEqual({
      ref: 'my-homebrew/chain-shirt',
      name: 'Chain Shirt',
      weight: 20,
      costCp: 5000,
      requiresAttunement: false,
      ammunition: false,
      description: null,
      weapon: null,
      armour: {
        type: 'medium',
        baseAc: 13,
        maxDexBonus: 2,
        stealthDisadvantage: false,
      },
    });
    const dagger = content.items.find((item) => item.ref === 'my-homebrew/ember-dagger');
    expect(dagger?.requiresAttunement).toBe(true);
    expect(dagger?.weapon?.properties).toEqual(['finesse', 'light']);
    expect(dagger?.weapon?.mastery).toBe('nick');
    expect(content.items.find((item) => item.ref === 'my-homebrew/traveler-pack')).toMatchObject({
      weapon: null,
      armour: null,
    });
  });

  it('reads a class and background package with its items, money and nested pool', async () => {
    const content = await listCreationContent(port);

    expect(content.startingEquipment).toEqual([
      {
        ref: 'my-homebrew/fighter-kit',
        name: 'Fighter Kit',
        ownerKind: 'class',
        owner: 'my-homebrew/fighter',
        entries: [
          {
            entryNo: 1,
            kind: 'item',
            item: 'my-homebrew/longsword',
            name: 'Longsword',
            quantity: 1,
            moneyCp: null,
            from: [],
          },
          {
            entryNo: 2,
            kind: 'item',
            item: 'my-homebrew/chain-shirt',
            name: 'Chain Shirt',
            quantity: 1,
            moneyCp: null,
            from: [],
          },
        ],
      },
      {
        ref: 'my-homebrew/wayfarer-kit',
        name: 'Wayfarer Kit',
        ownerKind: 'background',
        owner: 'my-homebrew/wayfarer',
        entries: [
          {
            entryNo: 1,
            kind: 'item',
            item: 'my-homebrew/traveler-pack',
            name: "Traveler's Pack",
            quantity: 1,
            moneyCp: null,
            from: [],
          },
          {
            entryNo: 2,
            kind: 'money',
            item: null,
            name: null,
            quantity: null,
            moneyCp: 200,
            from: [],
          },
          {
            entryNo: 3,
            kind: 'choice',
            item: null,
            name: null,
            quantity: 1,
            moneyCp: null,
            from: [
              { ref: 'my-homebrew/ember-dagger', name: 'Ember Dagger' },
              { ref: 'my-homebrew/shortbow', name: 'Shortbow' },
            ],
          },
        ],
      },
      {
        ref: 'my-homebrew/fighter-gold',
        name: 'Fighter Gold',
        ownerKind: 'class',
        owner: 'my-homebrew/fighter',
        entries: [
          {
            entryNo: 1,
            kind: 'money',
            item: null,
            name: null,
            quantity: null,
            moneyCp: 15000,
            from: [],
          },
        ],
      },
    ]);
  });
});
