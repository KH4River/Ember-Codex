import { emptyCharacter } from '../characters/emptyCharacter';
import { saveCharacter } from '../characters/saveCharacter';
import { resourceMax } from '../characters/sheetResources';
import { longRest, shortRest } from '../characters/sheetRest';
import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import { loadSheet } from '../db/repositories/sheet';
import { EN } from '../i18n/en';
import { translate } from '../i18n/messages';
import type { Character } from '../models/Character';
import type { SheetData } from '../models/Sheet';
import { importPack } from '../packs/importPack';
import { NodeSqlitePort } from '../testing/node-sqlite.port';

import { SRD_PACK_JSON } from './srdPack';

const english = (message: Parameters<typeof translate>[1]) => translate(EN, message);
const now = () => Date.parse('2026-12-20T12:00:00Z');

describe('the limited uses on the sheet of an SRD character', () => {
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

  async function sheetOf(
    name: string,
    species: string,
    variant: string | null,
    classRef: string,
    level: number,
    classSkills: string[],
    subclass: string | null = null,
  ): Promise<SheetData> {
    const character: Character = {
      ...emptyCharacter(`8b1f0000-0000-4000-8000-${String(name.length).padStart(12, '0')}`, name),
      species,
      variant,
      background: 'srd-5.2.1/acolyte',
      classes: [{ class: classRef, level, subclass }],
      skills: ['insight', 'religion', ...classSkills].map((skill) => ({
        skill: `srd-5.2.1/${skill}`,
        proficient: true,
        expertise: false,
      })),
      tools: [{ tool: 'srd-5.2.1/calligraphers-supplies', proficient: true }],
    };
    await saveCharacter(port, character);
    const sheet = await loadSheet(port, character.uuid);
    if (sheet === undefined) throw new Error(`${name} did not load`);
    return sheet;
  }

  const poolOf = (sheet: SheetData, slug: string) => {
    const pool = sheet.resources.find((entry) => entry.ref.endsWith(`/${slug}`));
    if (pool === undefined) throw new Error(`${slug} is not on the sheet`);
    return pool;
  };

  it('counts Channel Divinity for a level 11 Paladin and returns one use on a Short Rest', async () => {
    const sheet = await sheetOf('Paladin', 'srd-5.2.1/human', null, 'srd-5.2.1/paladin', 11, ['athletics', 'persuasion']);
    const pool = poolOf(sheet, 'paladin-channel-divinity');

    expect(resourceMax(sheet, pool)).toBe(3);

    const spent = {
      ...sheet,
      resources: sheet.resources.map((entry) => (entry === pool ? { ...entry, spent: 3 } : entry)),
    };
    expect(poolOf(shortRest(spent), 'paladin-channel-divinity').spent).toBe(2);
    expect(poolOf(longRest(spent, english, now, () => 0), 'paladin-channel-divinity').spent).toBe(0);
  });

  it('counts the free Hunter\'s Mark casts of a level 9 Ranger', async () => {
    const sheet = await sheetOf('Ranger', 'srd-5.2.1/human', null, 'srd-5.2.1/ranger', 9, ['stealth', 'survival', 'perception']);

    expect(resourceMax(sheet, poolOf(sheet, 'favored-enemy'))).toBe(4);
    expect(sheet.spellFreeCasts).toContainEqual(
      expect.objectContaining({ spell: 'srd-5.2.1/hunters-mark', interval: 'long_rest' }),
    );
  });

  it('gives an Orc Adrenaline Rush as often as the Proficiency Bonus, back on either rest', async () => {
    const sheet = await sheetOf('Orc', 'srd-5.2.1/orc', null, 'srd-5.2.1/fighter', 5, ['athletics', 'acrobatics']);
    const pool = poolOf(sheet, 'orc-adrenaline-rush');

    expect(resourceMax(sheet, pool)).toBe(3);

    const spent = {
      ...sheet,
      resources: sheet.resources.map((entry) => (entry === pool ? { ...entry, spent: 3 } : entry)),
    };
    expect(poolOf(shortRest(spent), 'orc-adrenaline-rush').spent).toBe(0);
  });

  it('gives a level 5 Wizard Arcane Recovery as a once-per-Long-Rest action', async () => {
    const sheet = await sheetOf('Wizard', 'srd-5.2.1/human', null, 'srd-5.2.1/wizard', 5, ['arcana', 'history']);

    expect(sheet.actions.map((entry) => entry.ref)).toContain('srd-5.2.1/arcane-recovery');
  });

  it('casts the level 3 Tiefling legacy spell once without a slot at character level 5', async () => {
    const sheet = await sheetOf(
      'Tiefling',
      'srd-5.2.1/tiefling',
      'srd-5.2.1/fiendish-legacy-infernal',
      'srd-5.2.1/fighter',
      5,
      ['athletics', 'acrobatics'],
    );

    expect(sheet.spellFreeCasts).toContainEqual(
      expect.objectContaining({ spell: 'srd-5.2.1/hellish-rebuke', interval: 'long_rest' }),
    );
    expect(poolOf(sheet, 'fiendish-legacy-infernal-lineage-spell-hellish-rebuke').spent).toBe(0);
  });
});
