import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import { loadCharacter } from '../db/repositories/characters';
import {
  getSpeciesDetail,
  listClassOptions,
  listClasses,
  listCreationContent,
} from '../db/repositories/creation-choices';
import { ensureSrdContent } from '../srd/ensureSrdContent';
import { characterFixture } from '../testing/character-fixture';
import { FIXTURE_SQL } from '../testing/pack-fixture';
import { NodeSqlitePort } from '../testing/node-sqlite.port';

import { CharacterImportError, CharacterValidationError } from './errors';
import { exportCharacter } from './exportCharacter';
import { importCharacterText } from './importCharacterText';
import { quickBuildCharacter } from './quickBuild';
import { saveCharacter } from './saveCharacter';

/** A file's journey: export, import into a database that has never seen the
 *  character, export again. The other cases pin the answers the round trip
 *  cannot show: an absent pack, a uuid the user already has, and a row the
 *  database refuses. */
describe('importing character text', () => {
  const openPort = async (withContent: boolean): Promise<NodeSqlitePort> => {
    const port = new NodeSqlitePort();
    await port.open();
    await runMigrations(port, MIGRATIONS);
    if (withContent) await port.exec(FIXTURE_SQL);
    return port;
  };

  const countRows = async (port: NodeSqlitePort, table: string): Promise<number> =>
    (await port.get<{ n: number }>(`SELECT COUNT(*) AS n FROM "${table}"`))!.n;

  const exportedFixture = async (): Promise<string> => {
    const source = await openPort(true);
    try {
      await saveCharacter(source, characterFixture);
      return await exportCharacter(source, characterFixture.uuid);
    } finally {
      await source.close();
    }
  };

  const editText = (contents: string, edit: (character: Record<string, unknown>) => void) => {
    const file = JSON.parse(contents) as { character: Record<string, unknown> };
    edit(file.character);
    return JSON.stringify(file);
  };

  it('gives back the same file after importing into an empty database', async () => {
    const text = await exportedFixture();
    const target = await openPort(true);
    try {
      const outcome = await importCharacterText(target, text);

      expect(outcome.status).toBe('imported');
      expect(await exportCharacter(target, characterFixture.uuid)).toBe(text);
    } finally {
      await target.close();
    }
  });

  it('names the missing pack and writes nothing', async () => {
    const text = await exportedFixture();
    const empty = await openPort(false);
    try {
      await expect(importCharacterText(empty, text)).rejects.toBeInstanceOf(
        CharacterImportError,
      );

      await expect(importCharacterText(empty, text)).rejects.toThrow(
        /uses "my-homebrew\/elf"; install pack "my-homebrew" first/,
      );
      expect(await countRows(empty, 'player_character')).toBe(0);
    } finally {
      await empty.close();
    }
  });

  it('imports a file written before identity and languages existed', async () => {
    const text = await exportedFixture();
    const older = editText(text, (character) => {
      delete character['identity'];
      delete character['languages'];
    });
    const target = await openPort(true);
    try {
      await importCharacterText(target, older);

      const loaded = await loadCharacter(target, characterFixture.uuid);
      expect(loaded?.identity).toEqual({
        alignment: null,
        appearance: null,
        backstory: null,
        personalityTraits: null,
        ideals: null,
        bonds: null,
        flaws: null,
      });
      expect(loaded?.languages).toEqual([]);
    } finally {
      await target.close();
    }
  });

  it('refuses a spell row the class cannot cast and writes nothing', async () => {
    const text = await exportedFixture();
    const target = await openPort(true);
    try {
      const illegal = editText(text, (character) => {
        character['cantrips'] = [
          { spell: 'my-homebrew/guiding-bolt', class: 'my-homebrew/star-priest' },
        ];
      });

      await expect(importCharacterText(target, illegal)).rejects.toThrow(
        /must use a cantrip in the Star Priest cantrip slot instead of "my-homebrew\/guiding-bolt"/,
      );
      expect(await countRows(target, 'player_character')).toBe(0);
    } finally {
      await target.close();
    }
  });

  it('reports a stored uuid as needs-mode and writes nothing', async () => {
    const text = await exportedFixture();
    const target = await openPort(true);
    try {
      await importCharacterText(target, text);
      const revised = editText(text, (character) => {
        character['name'] = 'Thia Revised';
      });

      const outcome = await importCharacterText(target, revised);

      expect(outcome.status).toBe('needs-mode');
      if (outcome.status === 'needs-mode') {
        expect(outcome.installed).toMatchObject({ uuid: characterFixture.uuid, name: 'Thia' });
        expect(outcome.contents).toContain('Thia Revised');
      }
      expect(await countRows(target, 'player_character')).toBe(1);
      expect(
        await target.get<{ name: string }>('SELECT name FROM player_character'),
      ).toEqual({ name: 'Thia' });
    } finally {
      await target.close();
    }
  });

  it('keeps the character id on replace and writes a new uuid on keep-both', async () => {
    const text = await exportedFixture();
    const target = await openPort(true);
    try {
      await importCharacterText(target, text);
      const before = await target.get<{ id: number }>('SELECT id FROM player_character');

      const revised = editText(text, (character) => {
        character['name'] = 'Thia Revised';
      });
      await importCharacterText(target, revised, { mode: 'replace' });
      expect(await target.get<{ id: number }>('SELECT id FROM player_character')).toEqual(
        before,
      );
      expect(
        await target.get<{ name: string }>('SELECT name FROM player_character'),
      ).toEqual({ name: 'Thia Revised' });

      const kept = await importCharacterText(target, revised, { mode: 'keep-both' });
      expect(kept.status).toBe('imported');
      if (kept.status === 'imported') {
        expect(kept.uuid).not.toBe(characterFixture.uuid);
      }
      expect(await countRows(target, 'player_character')).toBe(2);
    } finally {
      await target.close();
    }
  });

  it('resolves a grant slot by class, level and kind after the class id changed', async () => {
    const text = await exportedFixture();
    const target = await openPort(false);
    try {
      // A class inserted before the pack shifts every pack class id.
      await target.run(`INSERT INTO source (slug, name, version) VALUES ('dummy', 'Dummy', '1')`);
      await target.run(
        `INSERT INTO class (source_id, slug, name, hit_die, casting_progression)
         VALUES ((SELECT id FROM source WHERE slug = 'dummy'), 'dummy', 'Dummy', 8, 'none')`,
      );
      await target.exec(FIXTURE_SQL);

      const outcome = await importCharacterText(target, text);

      expect(outcome.status).toBe('imported');
      if (outcome.status === 'imported') {
        expect(outcome.character.grantPicks).toEqual(characterFixture.grantPicks);
      }
    } finally {
      await target.close();
    }
  });

  it('rolls the whole character back when a child row breaks a CHECK', async () => {
    const text = await exportedFixture();
    const target = await openPort(true);
    try {
      const broken = editText(text, (character) => {
        const abilities = character['abilities'] as { base: number }[];
        abilities[0].base = 0;
      });

      await expect(importCharacterText(target, broken)).rejects.toThrow();

      expect(await countRows(target, 'player_character')).toBe(0);
      expect(await countRows(target, 'character_ability')).toBe(0);
    } finally {
      await target.close();
    }
  });

  it('keeps a legacy +2/+1/+1 background distribution with a warning', async () => {
    const text = await exportedFixture();
    const target = await openPort(true);
    try {
      const broken = editText(text, (character) => {
        character['backgroundAsi'] = [
          { ability: 'DEX', bonus: 2 },
          { ability: 'CON', bonus: 1 },
          { ability: 'WIS', bonus: 1 },
        ];
      });

      const outcome = await importCharacterText(target, broken);

      expect(outcome.status).toBe('imported');
      expect(outcome.warnings).toEqual(
        expect.arrayContaining([expect.stringMatching(/background bonuses/)])
      );
      expect(await countRows(target, 'player_character')).toBe(1);
    } finally {
      await target.close();
    }
  });

  it('blocks a character that drops a granted proficiency or picks outside the class pool', async () => {
    const text = await exportedFixture();
    const target = await openPort(true);
    try {
      const missingGrant = editText(text, (character) => {
        const skills = character['skills'] as { skill: string }[];
        character['skills'] = skills.filter((entry) => entry.skill !== 'my-homebrew/skyriding');
      });

      await expect(importCharacterText(target, missingGrant)).rejects.toThrow(
        /granted but missing/,
      );
      expect(await countRows(target, 'player_character')).toBe(0);

      const overCount = editText(text, (character) => {
        const skills = character['skills'] as { skill: string; proficient: boolean }[];
        character['skills'] = [...skills, { skill: 'my-homebrew/stealth', proficient: true, expertise: false }];
      });
      await expect(importCharacterText(target, overCount)).rejects.toThrow(
        /creation options require 1 skill choice/,
      );
    } finally {
      await target.close();
    }
  });

  it('imports a file written before feature choices existed', async () => {
    const source = await openPort(true);
    let text = '';
    try {
      await ensureSrdContent(source);
      const [classes, content] = await Promise.all([
        listClasses(source),
        listCreationContent(source),
      ]);
      const [options, species] = await Promise.all([
        listClassOptions(source, 'srd-5.2.1/fighter'),
        getSpeciesDetail(source, 'srd-5.2.1/human'),
      ]);
      const built = quickBuildCharacter(
        {
          uuid: '8b1f0000-0000-4000-8000-0000000000fe',
          name: 'Old Hand',
          classRef: 'srd-5.2.1/fighter',
          speciesRef: 'srd-5.2.1/human',
          variantRef: null,
          backgroundRef: 'srd-5.2.1/soldier',
        },
        { classes, content, options, species },
      );
      if (built === null) throw new Error('the SRD character did not build');
      await saveCharacter(source, built.character);
      text = await exportCharacter(source, built.character.uuid);
    } finally {
      await source.close();
    }

    // An old file carries the skill a species choice granted but not the
    // choice row, so the class pool does not know who owns it.
    const older = editText(text, (character) => {
      delete character['featureChoices'];
    });
    const target = await openPort(true);
    try {
      await ensureSrdContent(target);
      const outcome = await importCharacterText(target, older);
      expect(outcome.status).toBe('imported');
      if (outcome.status === 'imported') expect(outcome.warnings).toEqual([]);
    } finally {
      await target.close();
    }
  });

  it('rejects malformed text as a validation problem and touches nothing', async () => {
    const target = await openPort(false);
    try {
      await expect(importCharacterText(target, '{"format":')).rejects.toBeInstanceOf(
        CharacterValidationError,
      );
      expect(await countRows(target, 'player_character')).toBe(0);
    } finally {
      await target.close();
    }
  });

  it('keeps an unknown character key and warns about it', async () => {
    const text = await exportedFixture();
    const target = await openPort(true);
    try {
      const typo = editText(text, (character) => {
        character['spellz'] = [];
      });

      const outcome = await importCharacterText(target, typo);

      expect(outcome.status).toBe('imported');
      expect(outcome.warnings).toContain('ignored unknown character key "spellz"');
    } finally {
      await target.close();
    }
  });
});
