import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { openDatabase } from '../db/openDatabase';
import {
  getSpeciesDetail,
  listClassOptions,
  listClasses,
  listCreationContent,
} from '../db/repositories/creation-choices';
import type { Character } from '../models/Character';
import { ensureSrdContent } from '../srd/ensureSrdContent';
import { NodeSqlitePort } from '../testing/node-sqlite.port';
import { quickBuildCharacter } from './quickBuild';
import { resolveCharacter } from './resolveCharacter';

const SRD = 'srd-5.2.1';

describe('total level warning', () => {
  let port: NodeSqlitePort;
  let wizard: Character;

  beforeAll(async () => {
    port = new NodeSqlitePort();
    await openDatabase(port);
    await ensureSrdContent(port);
    wizard = quickBuildCharacter(
      {
        uuid: '11111111-1111-4111-8111-111111111111',
        name: 'Ada',
        classRef: `${SRD}/wizard`,
        speciesRef: `${SRD}/human`,
        backgroundRef: `${SRD}/soldier`,
      },
      {
        classes: await listClasses(port),
        content: await listCreationContent(port),
        options: await listClassOptions(port, `${SRD}/wizard`),
        species: (await getSpeciesDetail(port, `${SRD}/human`))!,
      },
    )!.character;
  });

  afterAll(async () => {
    await port.close();
  });

  it('names the classes, not their refs', async () => {
    const character: Character = {
      ...wizard,
      classes: [
        { class: `${SRD}/wizard`, level: 20, subclass: null },
        { class: `${SRD}/fighter`, level: 1, subclass: null },
      ],
    };

    const { warnings } = await resolveCharacter(port, character);

    expect(warnings.join('\n')).toContain('across Wizard 20, Fighter 1');
  });
});
