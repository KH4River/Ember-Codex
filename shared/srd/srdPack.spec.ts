import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import type { PackFile } from '../models/ContentPack';
import { importPack } from '../packs/importPack';
import { NodeSqlitePort } from '../testing/node-sqlite.port';

import { SRD_PACK_JSON } from './srdPack';
import { SRD_PACK_ES_JSON } from './srdPackEs';

describe('generated SRD spell effects', () => {
  const walk = (extra: object) => ({ kind: 'walk', speedDelta: 0, ...extra });
  const saveAdvantage = (ability: string) => ({ scope: 'save', ability, kind: 'advantage' });
  const expected: Record<string, object> = {
    haste: {
      armourClass: { kind: 'bonus', base: 2 },
      speeds: [walk({ multiplier: 2 })],
      rollModifiers: [saveAdvantage('DEX')],
    },
    'gaseous-form': {
      speeds: [{ kind: 'fly', speedDelta: 0, fixed: 10 }],
      rollModifiers: ['STR', 'DEX', 'CON'].map(saveAdvantage),
    },
    'beacon-of-hope': {
      rollModifiers: [saveAdvantage('WIS'), { scope: 'death_save', kind: 'advantage' }],
    },
    'shield-of-faith': { armourClass: { kind: 'bonus', base: 2 } },
    'warding-bond': {
      armourClass: { kind: 'bonus', base: 1 },
      rollModifiers: [{ scope: 'save', kind: 'flat', amount: 1 }],
    },
    barkskin: { armourClass: { kind: 'minimum', base: 17 } },
    longstrider: { speeds: [walk({ speedDelta: 10 })] },
    fly: { speeds: [{ kind: 'fly', speedDelta: 0, fixed: 60 }] },
    'spider-climb': { speeds: [{ kind: 'climb', speedDelta: 0 }] },
    'freedom-of-movement': { speeds: [{ kind: 'swim', speedDelta: 0 }] },
  };

  for (const [edition, json] of [['English', SRD_PACK_JSON], ['Spanish', SRD_PACK_ES_JSON]]) {
    it(`carries what each spell changes on the sheet, in ${edition}`, () => {
      const pack = JSON.parse(json) as PackFile;
      for (const [key, shape] of Object.entries(expected)) {
        const spell = pack.spells!.find((row) => row.key === key)!;
        expect(spell.effects, key).toEqual([
          { key: `${key}-effect`, name: spell.name, baseValue: 0, ...shape },
        ]);
      }
    });
  }
});

/** The generated pack is content: every mechanic it authors must survive the
 *  importer, including a number the API publishes outside the prose. */
describe('the SRD starting equipment the API leaves out', () => {
  const instruments = ['bagpipes', 'drum', 'dulcimer', 'flute', 'horn', 'lute', 'lyre', 'viol'];
  const choicesOf = (json: string, key: string): string[][] => {
    const owner = JSON.parse(json).classes.find((entry: { key: string }) => entry.key === key);
    return owner.startingEquipment[0].entries
      .filter((entry: { choose?: number }) => entry.choose !== undefined)
      .map((entry: { from: string[] }) => entry.from);
  };

  it.each([
    ['English', SRD_PACK_JSON],
    ['Spanish', SRD_PACK_ES_JSON],
  ])('offers the Bard a musical instrument in the %s pack', (_name, json) => {
    const [pool] = choicesOf(json, 'bard');

    expect(pool).toEqual(expect.arrayContaining(instruments));
    expect(pool).not.toContain('smiths-tools');
  });

  it.each([
    ['English', SRD_PACK_JSON],
    ['Spanish', SRD_PACK_ES_JSON],
  ])('offers the Monk an artisan tool or an instrument in the %s pack', (_name, json) => {
    const [pool] = choicesOf(json, 'monk');

    expect(pool).toEqual(expect.arrayContaining([...instruments, 'smiths-tools']));
  });
});

describe('generated SRD pack', () => {
  let port: NodeSqlitePort;

  beforeEach(async () => {
    port = new NodeSqlitePort();
    await port.open();
    await runMigrations(port, MIGRATIONS);
    await importPack(port, JSON.parse(SRD_PACK_JSON));
  });

  afterEach(async () => {
    await port.close();
  });

  it('grants every Tiefling the Thaumaturgy cantrip in both editions', () => {
    for (const json of [SRD_PACK_JSON, SRD_PACK_ES_JSON]) {
      const pack = JSON.parse(json) as PackFile;
      const tiefling = pack.species?.find((entry) => entry.key === 'tiefling');
      const presence = tiefling?.features?.find(
        (feature) => feature.key === 'tiefling-otherworldly-presence',
      );

      expect(presence?.grantedSpells?.map((grant) => grant.spell)).toEqual(['thaumaturgy']);
    }
  });

  it('authors the Wood Elf speed increase as a speed effect', async () => {
    const rows = await port.all<{ speed_delta: number }>(
      `SELECT es.speed_delta
         FROM species_variant v
         JOIN feature f ON f.variant_id = v.id
         JOIN feature_effect fe ON fe.feature_id = f.id
         JOIN effect_speed es ON es.effect_id = fe.effect_id
        WHERE v.slug = 'elven-lineage-wood-elf'`,
    );

    expect(rows).toEqual([{ speed_delta: 5 }]);
  });

  it('stores the limited uses of the class and subclass features', async () => {
    const pools = await port.all<{ slug: string; max_uses: number | null }>(
      `SELECT r.slug, m.max_uses
         FROM resource r
         LEFT JOIN resource_max_by_level m ON m.resource_id = r.id AND m.class_level = 1
        WHERE r.slug IN ('favored-enemy', 'stroke-of-luck', 'dragon-wings')
        ORDER BY r.slug`,
    );
    const freeCasts = await port.all<{ interval: string }>(
      `SELECT fs.interval
         FROM spell_free_cast fs
         JOIN feature f ON f.id = fs.feature_id
        WHERE f.slug = 'ranger-favored-enemy'`,
    );
    const pactRestore = await port.all<{ pool: string }>(
      `SELECT r.pool
         FROM ability_action_slot_restore r
         JOIN ability_action a ON a.id = r.action_id
        WHERE a.slug = 'magical-cunning'`,
    );

    expect(pools).toEqual([
      { slug: 'dragon-wings', max_uses: null },
      { slug: 'favored-enemy', max_uses: 2 },
      { slug: 'stroke-of-luck', max_uses: null },
    ]);
    expect(freeCasts).toEqual([{ interval: 'long_rest' }]);
    expect(pactRestore).toEqual([{ pool: 'pact' }]);
  });

  it('stores the limited uses of the species features', async () => {
    const breath = await port.all<{ slug: string }>(
      `SELECT r.slug
         FROM resource r
         JOIN feature f ON f.id = r.feature_id
        WHERE f.slug = 'draconic-ancestor-red-draconic-breath-weapon-fire'`,
    );
    const lineageCast = await port.all<{ interval: string }>(
      `SELECT c.interval
         FROM spell_free_cast c
         JOIN feature f ON f.id = c.feature_id
        WHERE f.slug = 'elven-lineage-drow-lineage-spell-faerie-fire'`,
    );

    expect(breath).toEqual([{ slug: 'draconic-ancestor-red-draconic-breath-weapon-fire' }]);
    expect(lineageCast).toEqual([{ interval: 'long_rest' }]);
  });

  it('does not invent a speed effect for a variant the API leaves alone', async () => {
    const rows = await port.all<{ speed_delta: number }>(
      `SELECT es.speed_delta
         FROM species_variant v
         JOIN feature f ON f.variant_id = v.id
         JOIN feature_effect fe ON fe.feature_id = f.id
         JOIN effect_speed es ON es.effect_id = fe.effect_id
        WHERE v.slug = 'elven-lineage-high-elf'`,
    );

    expect(rows).toEqual([]);
  });

  it('asks a saving throw only of the spells that force one, in both editions', () => {
    const expected: Record<string, string | undefined> = {
      'black-tentacles': 'STR',
      'conjure-animals': 'DEX',
      'irresistible-dance': 'WIS',
      'beacon-of-hope': undefined,
      'find-steed': undefined,
      'giant-insect': undefined,
      hallow: undefined,
      haste: undefined,
      light: undefined,
      'plane-shift': undefined,
      'poison-spray': undefined,
      'summon-dragon': undefined,
    };
    for (const json of [SRD_PACK_JSON, SRD_PACK_ES_JSON]) {
      const spells = (JSON.parse(json) as PackFile).spells ?? [];
      const saves = Object.fromEntries(Object.keys(expected).map((key) =>
        [key, spells.find((spell) => spell.key === key)?.save?.ability]));

      expect(saves).toEqual(expected);
    }
  });

  it('grows the 2024 cantrip dice in both editions', () => {
    const expected = {
      'chill-touch': ['1d10', '5:2d10', '11:3d10', '17:4d10'],
      'starry-wisp': ['1d8', '5:2d8', '11:3d8', '17:4d8'],
      'vicious-mockery': ['1d6', '5:2d6', '11:3d6', '17:4d6'],
    };
    for (const json of [SRD_PACK_JSON, SRD_PACK_ES_JSON]) {
      const spells = (JSON.parse(json) as PackFile).spells ?? [];
      const dice = Object.fromEntries(Object.keys(expected).map((key) => {
        const spell = spells.find((entry) => entry.key === key);
        const grown = (spell?.scaling ?? []).map((row) => `${row.level}:${row.damage?.[0]?.dice}`);
        return [key, [spell?.damage?.[0]?.dice, ...grown]];
      }));

      expect(dice).toEqual(expected);
    }
  });

  it('rolls the damage the 2024 text states, and grows it with the slot', () => {
    const rows = (first: number, count: number, die: string, per = 1, tail = '') =>
      Array.from({ length: 10 - first }, (_, step) => `${first + step}:${count + step * per}${die}${tail}`);
    const expected: Record<string, (string | undefined)[]> = {
      'arcane-hand': ['5d8', ...rows(6, 7, 'd8', 2)],
      'arcane-sword': ['4d12 + MOD'],
      'chromatic-orb': ['3d8', ...rows(2, 4, 'd8')],
      disintegrate: ['10d6 + 40', ...rows(7, 13, 'd6', 3, ' + 40')],
      'dragons-breath': ['3d6', ...rows(3, 4, 'd6')],
      'flame-blade': ['3d6 + MOD', ...rows(3, 4, 'd6', 1, ' + MOD')],
      'giant-insect': [undefined],
      'glyph-of-warding': ['5d8', ...rows(4, 6, 'd8')],
      'ice-knife': ['1d10 & 2d6', ...rows(2, 3, 'd6').map((row) => row.replace(':', ':1d10 & '))],
      'spiritual-weapon': ['1d8 + MOD', ...rows(3, 2, 'd8', 1, ' + MOD')],
      'wall-of-ice': ['10d6 & 5d6*', ...[7, 8, 9].map((level) =>
        `${level}:${2 * level - 2}d6 & ${level - 1}d6*`)],
      'wall-of-thorns': ['7d8 & 7d8*', ...[7, 8, 9].map((level) =>
        `${level}:${level + 1}d8 & ${level + 1}d8*`)],
    };
    // A star marks damage rolled on its own.
    const dice = (damage: { dice: string; separate?: boolean }[] | undefined) =>
      damage?.map((entry) => (entry.separate ? `${entry.dice}*` : entry.dice)).join(' & ');
    for (const json of [SRD_PACK_JSON, SRD_PACK_ES_JSON]) {
      const spells = (JSON.parse(json) as PackFile).spells ?? [];
      const found = Object.fromEntries(Object.keys(expected).map((key) => {
        const spell = spells.find((entry) => entry.key === key);
        const scaled = (spell?.scaling ?? []).map((row) => `${row.level}:${dice(row.damage)}`);
        return [key, [dice(spell?.damage), ...scaled]];
      }));

      expect(found).toEqual(expected);
    }
  });

  it('heals what the 2024 text states, and more from a higher slot', () => {
    const rows = (first: number, count: number, die: string, per: number, tail = ' + MOD') =>
      Array.from({ length: 10 - first }, (_, step) => `${first + step}:${count + step * per}${die}${tail}`);
    const healing = (first: number, count: number, die: string, per: number, tail = ' + MOD') => [
      `${count}${die}${tail}`,
      ...rows(first, count, die, per, tail).slice(1),
    ];
    const expected = {
      'cure-wounds': healing(1, 2, 'd8', 2),
      'healing-word': healing(1, 2, 'd4', 2),
      'mass-cure-wounds': healing(5, 5, 'd8', 1),
      'mass-healing-word': healing(3, 2, 'd4', 1),
      'prayer-of-healing': healing(2, 2, 'd8', 1, ''),
      regenerate: ['4d8 + 15'],
      heal: ['70', '7:80', '8:90', '9:100'],
      'mass-heal': ['700'],
      'false-life': ['2d4 + 4 TEMP', ...[2, 3, 4, 5, 6, 7, 8, 9].map((level) =>
        `${level}:2d4 + ${5 * level - 1} TEMP`)],
      'conjure-celestial': ['4d12 + MOD', '8:5d12 + MOD', '9:6d12 + MOD'],
      'vampiric-touch': ['HALF', '4:undefined', '5:undefined', '6:undefined',
        '7:undefined', '8:undefined', '9:undefined'],
    };
    for (const json of [SRD_PACK_JSON, SRD_PACK_ES_JSON]) {
      const spells = (JSON.parse(json) as PackFile).spells ?? [];
      const found = Object.fromEntries(Object.keys(expected).map((key) => {
        const spell = spells.find((entry) => entry.key === key);
        const scaled = (spell?.scaling ?? []).map((row) => `${row.level}:${row.heal}`);
        return [key, [spell?.heal, ...scaled]];
      }));

      expect(found).toEqual(expected);
    }
  });

  it('names the save of a wall’s damage on passing through', () => {
    for (const json of [SRD_PACK_JSON, SRD_PACK_ES_JSON]) {
      const spells = (JSON.parse(json) as PackFile).spells ?? [];
      const saves = ['wall-of-ice', 'wall-of-thorns'].map(
        (key) => spells.find((entry) => entry.key === key)?.damage?.find((d) => d.separate)?.save,
      );

      expect(saves).toEqual(['CON', 'DEX']);
    }
  });

  it('lets the glyph deal the type its caster picks', () => {
    for (const json of [SRD_PACK_JSON, SRD_PACK_ES_JSON]) {
      const spells = (JSON.parse(json) as PackFile).spells ?? [];
      const glyph = spells.find((entry) => entry.key === 'glyph-of-warding')!;

      expect(glyph.damageTypes).toEqual(['acid', 'cold', 'fire', 'lightning', 'thunder']
        .map((damageType) => ({ damageType, selection: 'choice', delivery: 'cast' })));
    }
  });

  it('labels Paladin and Ranger as half casters in both editions', () => {
    for (const json of [SRD_PACK_JSON, SRD_PACK_ES_JSON]) {
      const pack = JSON.parse(json) as PackFile;
      const halfCasters = pack.classes
        ?.filter((entry) => entry.castingProgression === 'half')
        .map((entry) => entry.key)
        .sort();

      expect(halfCasters).toEqual(['paladin', 'ranger']);
    }
  });

  it('keeps a Spanish class table as rows, not a colon run', () => {
    const pack = JSON.parse(SRD_PACK_ES_JSON) as PackFile;
    const spellcasting = pack.classes
      ?.find((entry) => entry.key === 'sorcerer')
      ?.features?.find((entry) => entry.key === 'sorcerer-spellcasting');
    const description = spellcasting?.description ?? '';

    // The sheet renders a description as prose, so a markdown separator row
    // reaches the player as a line of dashes and colons.
    expect(description).not.toMatch(/^[| \t:-]*-[| \t:-]*$/m);
    expect(description).toContain('Nivel | Bonificador por competencia');
  });

  it('names the Spanish edition’s mechanics after the feature that owns them', () => {
    const pack = JSON.parse(SRD_PACK_ES_JSON) as PackFile;
    const innate = pack.classes
      ?.find((entry) => entry.key === 'sorcerer')
      ?.features?.find((entry) => entry.key === 'sorcerer-innate-sorcery');
    const effect = pack.effects?.find((entry) => entry.key === 'innate-sorcery');
    const step = innate?.actions?.[0]?.steps?.[0];

    // The translation renames the feature, so the pool, the activation step and
    // the effect it starts must follow it; one mechanic, one name.
    expect(innate?.resources?.[0]?.name).toBe('Hechicería innata');
    expect(step?.kind === 'apply_effect' ? step.name : null).toBe('Hechicería innata');
    expect(effect?.name).toBe('Hechicería innata');
  });

  it.each([SRD_PACK_JSON, SRD_PACK_ES_JSON])('files Hide Armor as medium, and ends the Ladder at its own text', (json) => {
    const { items } = JSON.parse(json) as PackFile;
    expect(items?.find((item) => item.key === 'hide-armor')?.armour?.armourType).toBe('medium');
    expect(items?.find((item) => item.key === 'ladder')?.description).not.toContain('SP)');
  });
});

describe('generated SRD tool abilities', () => {
  const EDITIONS = [
    ['English', SRD_PACK_JSON],
    ['Spanish', SRD_PACK_ES_JSON],
  ] as const;

  for (const [edition, json] of EDITIONS) {
    it(`gives every ${edition} tool the ability its checks use`, () => {
      const tools = (JSON.parse(json) as PackFile).tools ?? [];
      const abilities = new Map(tools.map((tool) => [tool.key, tool.ability]));

      expect(tools.filter((tool) => tool.ability === undefined)).toEqual([]);
      expect(abilities.get('herbalism-kit')).toBe('INT');
      expect(abilities.get('thieves-tools')).toBe('DEX');
      expect(abilities.get('smiths-tools')).toBe('STR');
      expect(abilities.get('flute')).toBe('CHA');
    });
  }
});
