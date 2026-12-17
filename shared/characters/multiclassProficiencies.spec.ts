import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { openDatabase } from '../db/openDatabase';
import {
  getSpeciesDetail,
  listClassOptions,
  listClasses,
  listCreationContent,
} from '../db/repositories/creation-choices';
import { loadCharacter } from '../db/repositories/characters';
import { loadSheet } from '../db/repositories/sheet';
import { exportPack } from '../packs/exportPack';
import { ensureSrdContent } from '../srd/ensureSrdContent';
import { NodeSqlitePort } from '../testing/node-sqlite.port';
import type { Character, ClassChoice, CreationContent } from '../models/Character';
import { buildProficiencyPlanFor } from './proficiencies';
import { quickBuildCharacter } from './quickBuild';
import { saveCharacter } from './saveCharacter';

const SRD = 'srd-5.2.1';

describe('multiclass proficiencies', () => {
  let port: NodeSqlitePort;
  let classes: ClassChoice[];
  let content: CreationContent;
  let wizard: Character;

  const classOf = (key: string): ClassChoice =>
    classes.find((entry) => entry.ref === `${SRD}/${key}`)!;

  const planFor = (...keys: string[]) =>
    buildProficiencyPlanFor(undefined, keys.map(classOf), []);

  const skill = (key: string) => ({ skill: `${SRD}/${key}`, proficient: true, expertise: false });

  const withFighter = (uuid: string): Character => ({
    ...wizard,
    uuid,
    classes: [...wizard.classes, { class: `${SRD}/fighter`, level: 1, subclass: null }],
  });

  beforeAll(async () => {
    port = new NodeSqlitePort();
    await openDatabase(port);
    await ensureSrdContent(port);
    classes = await listClasses(port);
    content = await listCreationContent(port);
    wizard = quickBuildCharacter(
      {
        uuid: '11111111-1111-4111-8111-111111111111',
        name: 'Ada',
        classRef: `${SRD}/wizard`,
        speciesRef: `${SRD}/human`,
        backgroundRef: `${SRD}/soldier`,
      },
      {
        classes,
        content,
        options: await listClassOptions(port, `${SRD}/wizard`),
        species: (await getSpeciesDetail(port, `${SRD}/human`))!,
      },
    )!.character;
  });

  afterAll(async () => {
    await port.close();
  });

  it('asks an added class only for what multiclassing gives', () => {
    expect(planFor('wizard', 'fighter').skillChoice?.choose).toBe(2);
    expect(planFor('wizard', 'rogue').skillChoice?.choose).toBe(3);
    expect(planFor('wizard', 'rogue').grantedTools.map((tool) => tool.ref)).toEqual([
      `${SRD}/thieves-tools`,
    ]);
    expect(planFor('wizard', 'bard').skillChoice?.choose).toBe(3);
    expect(planFor('wizard', 'bard').toolChoice?.choose).toBe(1);
  });

  it('gives an added class only its multiclass armour and weapons', () => {
    const plan = planFor('wizard', 'fighter');

    expect([...plan.armourTypes].sort()).toEqual(['light', 'medium', 'shield']);
    expect([...plan.weaponCategories].sort()).toEqual([
      'martial_melee',
      'martial_ranged',
      'simple_melee',
      'simple_ranged',
    ]);
  });

  it('saves and restores a second class that added no skill', async () => {
    const character = withFighter('22222222-2222-4222-8222-222222222222');

    await saveCharacter(port, character);

    expect((await loadCharacter(port, character.uuid))?.classes).toHaveLength(2);
  });

  it('still restores one that carries the second class skills', async () => {
    const character = withFighter('33333333-3333-4333-8333-333333333333');
    character.skills = [...wizard.skills, skill('perception'), skill('survival')];

    await expect(saveCharacter(port, character)).resolves.toBeDefined();
  });

  it('restores one whose classes are not listed first class first', async () => {
    const character = withFighter('55555555-5555-4555-8555-555555555555');
    character.classes = [...character.classes].reverse();

    await expect(saveCharacter(port, character)).resolves.toBeDefined();
  });

  it('refuses one that is short of its first class skills', async () => {
    const character = withFighter('44444444-4444-4444-8444-444444444444');
    character.skills = wizard.skills.slice(0, -2);

    await expect(saveCharacter(port, character)).rejects.toThrow('skill choice');
  });

  it('shows the same training on the sheet', async () => {
    const sheet = await loadSheet(port, '22222222-2222-4222-8222-222222222222');

    expect([...sheet!.training.armourTypes].sort()).toEqual(['light', 'medium', 'shield']);
  });

  it('writes the multiclass list back out with the pack', async () => {
    const pack = await exportPack(port, SRD);

    expect(pack).toContain('"multiclass"');
  });
});
