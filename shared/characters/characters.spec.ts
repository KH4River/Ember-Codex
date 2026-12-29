import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import { listCharacters, loadCharacter } from '../db/repositories/characters';
import type { Character } from '../models/Character';
import { characterFixture } from '../testing/character-fixture';
import { FIXTURE_SQL } from '../testing/pack-fixture';
import { NodeSqlitePort } from '../testing/node-sqlite.port';

import { saveCharacter } from './saveCharacter';

/** Persistence is the character tables written and read back as one object.
 *  The fixture has one row in every table, so a forgotten column shows up as a
 *  difference here rather than in an export months later. */
describe('saving and loading a character', () => {
  let port: NodeSqlitePort;

  const countRows = async (table: string): Promise<number> =>
    (await port.get<{ n: number }>(`SELECT COUNT(*) AS n FROM "${table}"`))!.n;

  beforeEach(async () => {
    port = new NodeSqlitePort();
    await port.open();
    await runMigrations(port, MIGRATIONS);
    await port.exec(FIXTURE_SQL);
  });

  afterEach(async () => {
    await port.close();
  });

  it('writes and reads back every table', async () => {
    await saveCharacter(port, characterFixture);

    expect(await loadCharacter(port, characterFixture.uuid)).toEqual(characterFixture);
  });

  it('keeps equipped and attuned state through a save and load', async () => {
    const character: Character = {
      ...characterFixture,
      items: [
        { item: 'my-homebrew/longsword', quantity: 1, equipped: true, attuned: false },
        { item: 'my-homebrew/ember-dagger', quantity: 1, equipped: false, attuned: true },
      ],
    };
    await saveCharacter(port, character);

    const loaded = (await loadCharacter(port, character.uuid))?.items ?? [];
    expect(loaded).toHaveLength(2);
    expect(loaded.find((entry) => entry.item === 'my-homebrew/longsword')).toEqual({
      item: 'my-homebrew/longsword',
      quantity: 1,
      equipped: true,
      attuned: false,
    });
    expect(loaded.find((entry) => entry.item === 'my-homebrew/ember-dagger')).toEqual({
      item: 'my-homebrew/ember-dagger',
      quantity: 1,
      equipped: false,
      attuned: true,
    });
  });

  it('keeps the advantage habits of one character', async () => {
    const character = {
      ...characterFixture,
      rules: { ...characterFixture.rules, rollPreferences: { weapon_attack: 'always' as const } },
    };

    await saveCharacter(port, character);

    const stored = await loadCharacter(port, character.uuid);
    expect(stored?.rules.rollPreferences).toEqual({ weapon_attack: 'always' });
  });

  it('keeps the shortcuts', async () => {
    const character = {
      ...characterFixture,
      rules: { ...characterFixture.rules, shortcuts: ['spells', 'features'] as const },
    };

    await saveCharacter(port, character);

    const stored = await loadCharacter(port, character.uuid);
    expect(stored?.rules.shortcuts).toEqual(['spells', 'features']);
  });

  it('reads half a pair of shortcuts as none', async () => {
    await saveCharacter(port, characterFixture);
    await port.run(`UPDATE character_rule_preference SET shortcut_first = 'spells'`);

    const stored = await loadCharacter(port, characterFixture.uuid);
    expect(stored?.rules.shortcuts).toBeUndefined();
  });

  it('stores the image columns 002 added', async () => {
    await saveCharacter(port, characterFixture);

    expect(
      await port.get<{ image_src: string; image_alt_text: string }>(
        'SELECT image_src, image_alt_text FROM player_character WHERE uuid = ?',
        [characterFixture.uuid],
      ),
    ).toEqual({
      image_src: 'https://placehold.co/100x100',
      image_alt_text: 'Thia, a high elf fighter',
    });
  });

  it('refuses a second class the character does not qualify for', async () => {
    const unqualified: Character = {
      ...characterFixture,
      abilities: characterFixture.abilities.map((entry) =>
        entry.ability === 'DEX' ? { ...entry, base: 10 } : entry,
      ),
      classes: [
        { class: 'my-homebrew/fighter', level: 4, subclass: 'my-homebrew/champion' },
        { class: 'my-homebrew/rogue', level: 1, subclass: null },
      ],
      spells: [],
      cantrips: [],
      grantedSpells: [],
      spellSlotSpends: [],
    };

    await expect(saveCharacter(port, unqualified)).rejects.toThrow(
      'meet the Rogue multiclass requirement: DEX 13',
    );
  });

  it('accepts the same second class when the multiclass rule is off', async () => {
    const unqualified: Character = {
      ...characterFixture,
      abilities: characterFixture.abilities.map((entry) =>
        entry.ability === 'DEX' ? { ...entry, base: 10 } : entry,
      ),
      rules: { ...characterFixture.rules, obeyMulticlassRequirements: false },
      classes: [
        { class: 'my-homebrew/fighter', level: 4, subclass: 'my-homebrew/champion' },
        { class: 'my-homebrew/rogue', level: 1, subclass: null },
      ],
      spells: [],
      cantrips: [],
      grantedSpells: [],
      spellSlotSpends: [],
    };

    await saveCharacter(port, unqualified);

    expect((await loadCharacter(port, unqualified.uuid))?.classes).toEqual(
      unqualified.classes,
    );
  });

  it('keeps the classes in the order they were taken', async () => {
    const rogueFirst: Character = {
      ...characterFixture,
      rules: { ...characterFixture.rules, obeyMulticlassRequirements: false },
      classes: [
        { class: 'my-homebrew/rogue', level: 1, subclass: null },
        { class: 'my-homebrew/fighter', level: 4, subclass: 'my-homebrew/champion' },
      ],
      spells: [],
      cantrips: [],
      grantedSpells: [],
      spellSlotSpends: [],
    };

    await saveCharacter(port, rogueFirst);

    expect((await loadCharacter(port, rogueFirst.uuid))?.classes).toEqual(rogueFirst.classes);
  });

  it('lists a saved character with its species, background and total level', async () => {
    await saveCharacter(port, characterFixture);

    expect(await listCharacters(port)).toEqual([
      {
        uuid: characterFixture.uuid,
        name: 'Thia',
        imageSrc: 'https://placehold.co/100x100',
        imageAltText: 'Thia, a high elf fighter',
        species: 'Elf',
        background: 'Wayfarer',
        level: 5,
        classes: [
          { name: 'Fighter', level: 4 },
          { name: 'Star Priest', level: 1 },
        ],
      },
    ]);
  });

  it('keeps milestone levelling as a NULL experience total', async () => {
    const milestone = { ...characterFixture, experiencePoints: null };
    await saveCharacter(port, milestone);

    expect((await loadCharacter(port, milestone.uuid))?.experiencePoints).toBeNull();
  });

  it('accepts the +2/+1/+1 background distribution', async () => {
    const distributed: Character = {
      ...characterFixture,
      backgroundAsi: [
        { ability: 'DEX', bonus: 2 },
        { ability: 'CON', bonus: 1 },
        { ability: 'WIS', bonus: 1 },
      ],
    };
    await saveCharacter(port, distributed);

    expect((await loadCharacter(port, distributed.uuid))?.backgroundAsi).toEqual(
      distributed.backgroundAsi,
    );
  });

  it('stores a feat choice and reads its ability bonus back', async () => {
    await port.exec(`
      INSERT INTO feat_choice (feat_id, choice_key, kind, choose, ability_bonus)
      VALUES ((SELECT id FROM feat WHERE slug = 'alert'), 'ability', 'ability', 1, 1);
      UPDATE feat_choice SET ability_max = 30 WHERE choice_key = 'ability';
    `);
    const character: Character = {
      ...characterFixture,
      featureChoices: [
        ...characterFixture.featureChoices,
        {
          feature: 'my-homebrew/alert',
          choiceKey: 'ability',
          pickNo: 1,
          payload: { ability: 'DEX' },
          bonus: 1,
        },
      ],
    };

    await saveCharacter(port, character);

    const loaded = await loadCharacter(port, character.uuid);
    expect(
      loaded?.featureChoices.find((pick) => pick.feature === 'my-homebrew/alert'),
    ).toMatchObject({
      choiceKey: 'ability',
      payload: { ability: 'DEX' },
      bonus: 1,
      bonusMax: 30,
    });
    expect(await countRows('character_feat_choice')).toBe(1);
  });

  it('writes a row in every character table', async () => {
    await saveCharacter(port, characterFixture);

    const expected: Record<string, number> = {
      player_character: 1,
      character_rule_preference: 1,
      character_ability: 6,
      character_background_asi: 3,
      character_skill: 2,
      character_tool: 2,
      character_class: 2,
      character_grant_pick: 3,
      character_asi_bonus: 1,
      character_origin_feat: 1,
      character_epic_boon: 1,
      character_granted_spell: 1,
      character_spell: 1,
      character_cantrip: 1,
      character_item: 1,
      character_condition: 2,
      character_effect_uses: 1,
      character_damage_modifier: 5,
      character_spell_slot_spends: 1,
    };

    for (const [table, count] of Object.entries(expected)) {
      expect(await countRows(table), table).toBe(count);
    }
  });

  it('replaces the child rows instead of duplicating them', async () => {
    await saveCharacter(port, characterFixture);
    await saveCharacter(port, characterFixture);

    expect(await countRows('character_ability')).toBe(6);
    expect(await countRows('character_grant_pick')).toBe(3);
    expect(await countRows('player_character')).toBe(1);
  });

  it('keeps the database id when a character is replaced', async () => {
    await saveCharacter(port, characterFixture);
    const before = await port.get<{ id: number }>(
      'SELECT id FROM player_character WHERE uuid = ?',
      [characterFixture.uuid],
    );

    await saveCharacter(port, { ...characterFixture, name: 'Thia Revised' });

    const after = await port.get<{ id: number }>(
      'SELECT id FROM player_character WHERE uuid = ?',
      [characterFixture.uuid],
    );
    expect(after?.id).toBe(before?.id);
    expect((await loadCharacter(port, characterFixture.uuid))?.name).toBe('Thia Revised');
  });

  it('returns undefined for a uuid that is not stored', async () => {
    expect(await loadCharacter(port, '00000000-0000-4000-8000-000000000000')).toBeUndefined();
  });
});
