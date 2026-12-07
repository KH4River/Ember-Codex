import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import {
  getSpeciesDetail,
  listClassOptions,
  listClasses,
  listCreationContent,
} from '../db/repositories/creation-choices';
import type { Character, ClassChoice } from '../models/Character';
import { NodeSqlitePort } from '../testing/node-sqlite.port';
import { quickBuildCharacter } from './quickBuild';
import { saveCharacter } from './saveCharacter';
import { loadSheet } from '../db/repositories/sheet';
import { ensureSrdContent } from '../srd/ensureSrdContent';

/** The eleven-row creation matrix, headless. Each row builds a legal character
 *  from the seeded pack, saves it through the real writer and reads the sheet
 *  back, so a slot table or a proficiency plan that drifts fails here rather
 *  than in a manual pass. */
describe('creation matrix', () => {
  let port: NodeSqlitePort;
  let classes: ClassChoice[];
  let content: Awaited<ReturnType<typeof listCreationContent>>;

  beforeEach(async () => {
    port = new NodeSqlitePort();
    await port.open();
    await runMigrations(port, MIGRATIONS);
    await ensureSrdContent(port);
    classes = await listClasses(port);
    content = await listCreationContent(port);
  });

  afterEach(async () => {
    await port.close();
  });

  const build = async (row: {
    classRef: string;
    speciesRef: string;
    backgroundRef: string;
    variantRef?: string | null;
  }): Promise<Character> => {
    const options = await listClassOptions(port, row.classRef);
    const species = await getSpeciesDetail(port, row.speciesRef);
    const result = quickBuildCharacter(
      {
        uuid: crypto.randomUUID(),
        name: 'Matrix',
        classRef: row.classRef,
        speciesRef: row.speciesRef,
        variantRef: row.variantRef ?? null,
        backgroundRef: row.backgroundRef,
      },
      { classes, content, options, species },
    );
    if (result === null) throw new Error(`the matrix row ${row.classRef} did not build`);
    return result.character;
  };

  const topUpPicks = (character: Character): Character => {
    const background = content.backgrounds.find(
      (entry) => entry.ref === character.background,
    );
    const classChoices = character.classes
      .map((entry) => classes.find((candidate) => candidate.ref === entry.class))
      .filter((entry): entry is ClassChoice => entry !== undefined);

    const grantedSkills = new Set([
      ...(background?.skills ?? []).map((entry) => entry.ref),
      ...classChoices.flatMap((entry) => entry.skills.map((pick) => pick.ref)),
    ]);
    const skillPool = classChoices.flatMap(
      (entry) => entry.skillChoice?.from.map((pick) => pick.ref) ?? [],
    );
    const skillCount = classChoices.reduce(
      (sum, entry) => sum + (entry.skillChoice?.choose ?? 0),
      0,
    );
    const grantedTools = new Set([
      ...(background?.tools ?? []).map((entry) => entry.ref),
      ...classChoices.flatMap((entry) => entry.tools.map((pick) => pick.ref)),
    ]);
    const toolPool = [
      ...classChoices.flatMap(
        (entry) => entry.toolChoice?.from.map((pick) => pick.ref) ?? [],
      ),
      ...(background?.toolChoice?.from.map((pick) => pick.ref) ?? []),
    ];
    const toolCount =
      classChoices.reduce((sum, entry) => sum + (entry.toolChoice?.choose ?? 0), 0) +
      (background?.toolChoice?.choose ?? 0);

    const fill = <T>(
      current: readonly T[],
      refOf: (entry: T) => string,
      granted: ReadonlySet<string>,
      pool: readonly string[],
      count: number,
      make: (ref: string) => T,
    ): T[] => {
      const chosen = current.filter(
        (entry) => !granted.has(refOf(entry)) && pool.includes(refOf(entry)),
      );
      const untouched = current.filter((entry) => !chosen.includes(entry));
      const kept = chosen.slice(0, count);
      const picked = new Set(kept.map(refOf));
      for (const ref of pool) {
        if (kept.length >= count) break;
        if (granted.has(ref) || picked.has(ref)) continue;
        kept.push(make(ref));
        picked.add(ref);
      }
      return [...untouched, ...kept];
    };

    return {
      ...character,
      skills: fill(
        character.skills,
        (entry) => entry.skill,
        grantedSkills,
        skillPool,
        skillCount,
        (skill) => ({ skill, proficient: true, expertise: false }),
      ),
      tools: fill(
        character.tools,
        (entry) => entry.tool,
        grantedTools,
        toolPool,
        toolCount,
        (tool) => ({ tool, proficient: true }),
      ),
    };
  };

  const save = async (character: Character): Promise<void> => {
    await saveCharacter(port, character, { mode: 'replace' });
  };

  it('builds every level-1 row and reads its slots', async () => {
    const rows = [
      {
        classRef: 'srd-5.2.1/fighter',
        speciesRef: 'srd-5.2.1/human',
        backgroundRef: 'srd-5.2.1/soldier',
        slots: [],
      },
      {
        classRef: 'srd-5.2.1/rogue',
        speciesRef: 'srd-5.2.1/elf',
        variantRef: 'srd-5.2.1/elven-lineage-high-elf',
        backgroundRef: 'srd-5.2.1/criminal',
        slots: [],
      },
      {
        classRef: 'srd-5.2.1/cleric',
        speciesRef: 'srd-5.2.1/dwarf',
        backgroundRef: 'srd-5.2.1/acolyte',
        slots: [
          { pool: 'spellcasting', level: 1, max: 2 },
        ],
      },
      {
        classRef: 'srd-5.2.1/druid',
        speciesRef: 'srd-5.2.1/elf',
        variantRef: 'srd-5.2.1/elven-lineage-wood-elf',
        backgroundRef: 'srd-5.2.1/sage',
        slots: [
          { pool: 'spellcasting', level: 1, max: 2 },
        ],
      },
      {
        classRef: 'srd-5.2.1/warlock',
        speciesRef: 'srd-5.2.1/tiefling',
        variantRef: 'srd-5.2.1/fiendish-legacy-infernal',
        backgroundRef: 'srd-5.2.1/criminal',
        slots: [{ pool: 'pact', level: 1, max: 1 }],
      },
      {
        classRef: 'srd-5.2.1/wizard',
        speciesRef: 'srd-5.2.1/human',
        backgroundRef: 'srd-5.2.1/sage',
        slots: [
          { pool: 'spellcasting', level: 1, max: 2 },
        ],
      },
    ];

    for (const row of rows) {
      const character = await build(row);
      await save(character);
      const sheet = await loadSheet(port, character.uuid);
      expect(sheet?.spellSlotMax, row.classRef).toEqual(row.slots);
    }
  });

  it('gives Paladin and Ranger their class table slots at every level', async () => {
    // Slots per spell level 1-5, by class level. The two classes share a table.
    const table = [
      [2], [2], [3], [3], [4, 2], [4, 2], [4, 3], [4, 3], [4, 3, 2], [4, 3, 2],
      [4, 3, 3], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 2],
      [4, 3, 3, 3, 1], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2], [4, 3, 3, 3, 2],
    ];

    for (const classRef of ['srd-5.2.1/paladin', 'srd-5.2.1/ranger']) {
      const character = await build({
        classRef,
        speciesRef: 'srd-5.2.1/human',
        backgroundRef: 'srd-5.2.1/soldier',
      });
      for (const [index, counts] of table.entries()) {
        const level = index + 1;
        await save(
          topUpPicks({ ...character, classes: [{ class: classRef, level, subclass: null }] }),
        );

        const sheet = await loadSheet(port, character.uuid);

        expect(sheet?.spellSlotMax, `${classRef} ${level}`).toEqual(
          counts.map((max, slot) => ({ pool: 'spellcasting', level: slot + 1, max })),
        );
      }
    }
  });

  it('rounds half of a Paladin or Ranger level up when multiclassed', async () => {
    const rows = [
      { halfClass: 'srd-5.2.1/paladin', halfLevel: 3, sorcererLevel: 1, slots: [4, 2] },
      { halfClass: 'srd-5.2.1/ranger', halfLevel: 4, sorcererLevel: 3, slots: [4, 3, 2] },
    ];

    for (const row of rows) {
      const character = await build({
        classRef: row.halfClass,
        speciesRef: 'srd-5.2.1/human',
        backgroundRef: 'srd-5.2.1/soldier',
      });
      await save(
        topUpPicks({
          ...character,
          rules: { ...character.rules, obeyMulticlassRequirements: false },
          classes: [
            { class: row.halfClass, level: row.halfLevel, subclass: null },
            { class: 'srd-5.2.1/sorcerer', level: row.sorcererLevel, subclass: null },
          ],
        }),
      );

      const sheet = await loadSheet(port, character.uuid);

      expect(sheet?.spellSlotMax, row.halfClass).toEqual(
        row.slots.map((max, slot) => ({ pool: 'spellcasting', level: slot + 1, max })),
      );
    }
  });

  it('combines Cleric 3 and Wizard 2 into a caster level of five', async () => {
    const character = await build({
      classRef: 'srd-5.2.1/cleric',
      speciesRef: 'srd-5.2.1/dwarf',
      backgroundRef: 'srd-5.2.1/acolyte',
    });
    const multiclass: Character = topUpPicks({
      ...character,
      rules: { ...character.rules, obeyMulticlassRequirements: false },
      classes: [
        { class: 'srd-5.2.1/cleric', level: 3, subclass: null },
        { class: 'srd-5.2.1/wizard', level: 2, subclass: null },
      ],
    });
    await save(multiclass);

    const sheet = await loadSheet(port, multiclass.uuid);
    expect(sheet?.spellSlotMax).toEqual([
      { pool: 'spellcasting', level: 1, max: 4 },
      { pool: 'spellcasting', level: 2, max: 3 },
      { pool: 'spellcasting', level: 3, max: 2 },
    ]);
  });

  it('keeps Warlock 2 Pact Magic separate from Sorcerer 3', async () => {
    const character = await build({
      classRef: 'srd-5.2.1/warlock',
      speciesRef: 'srd-5.2.1/tiefling',
      variantRef: 'srd-5.2.1/fiendish-legacy-infernal',
      backgroundRef: 'srd-5.2.1/criminal',
    });
    const multiclass: Character = topUpPicks({
      ...character,
      rules: { ...character.rules, obeyMulticlassRequirements: false },
      classes: [
        { class: 'srd-5.2.1/warlock', level: 2, subclass: null },
        { class: 'srd-5.2.1/sorcerer', level: 3, subclass: null },
      ],
    });
    await save(multiclass);

    const sheet = await loadSheet(port, multiclass.uuid);
    expect(sheet?.spellSlotMax).toEqual([
      { pool: 'spellcasting', level: 1, max: 4 },
      { pool: 'spellcasting', level: 2, max: 2 },
      { pool: 'pact', level: 1, max: 2 },
    ]);
  });
});
