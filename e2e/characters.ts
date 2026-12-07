import type {
  Character,
  ClassChoice,
  ClassOptions,
  CreationContent,
  SpeciesDetail,
} from '../shared/models/Character';
import { quickBuildCharacter } from '../shared/characters/quickBuild';
import { openDatabase } from '../shared/db/openDatabase';
import {
  getSpeciesDetail,
  listClassOptions,
  listClasses,
  listCreationContent,
} from '../shared/db/repositories/creation-choices';
import { ensureSrdContent } from '../shared/srd/ensureSrdContent';
import { NodeSqlitePort } from '../shared/testing/node-sqlite.port';

/** The sheet needs stored characters, and the creation page is the wrong place
 *  for a read-only acceptance run. Quick build fills an ordinary level-1
 *  character from the seeded SRD in a throwaway database; the result is saved
 *  into the app under test through the preload bridge. */

export interface E2eCharacters {
  fighter: Character;
  wizard: Character;
}

interface SheetSources {
  classes: ClassChoice[];
  content: CreationContent;
  species: SpeciesDetail;
}

const SRD = 'srd-5.2.1';

export async function buildE2eCharacters(uuids: {
  fighter: string;
  wizard: string;
}): Promise<E2eCharacters> {
  const port = new NodeSqlitePort();
  try {
    await openDatabase(port);
    await ensureSrdContent(port);

    const classes = await listClasses(port);
    const content = await listCreationContent(port);
    const species = await getSpeciesDetail(port, `${SRD}/human`);
    if (species === null) {
      throw new Error('the seeded SRD has no human');
    }
    const sources: SheetSources = { classes, content, species };

    const fighterOptions = await listClassOptions(port, `${SRD}/fighter`);
    const wizardOptions = await listClassOptions(port, `${SRD}/wizard`);

    const fighter = buildCharacter(sources, {
      classRef: `${SRD}/fighter`,
      options: fighterOptions,
      name: 'E2E Fighter',
      uuid: uuids.fighter,
    });
    const wizard = buildCharacter(sources, {
      classRef: `${SRD}/wizard`,
      options: wizardOptions,
      name: 'E2E Wizard',
      uuid: uuids.wizard,
    });
    return { fighter, wizard: withWizardSpells(wizard) };
  } finally {
    await port.close();
  }
}

function buildCharacter(
  sources: SheetSources,
  request: { classRef: string; options: ClassOptions; name: string; uuid: string },
): Character {
  const result = quickBuildCharacter(
    {
      uuid: request.uuid,
      name: request.name,
      classRef: request.classRef,
      speciesRef: `${SRD}/human`,
      backgroundRef: `${SRD}/soldier`,
    },
    {
      classes: sources.classes,
      content: sources.content,
      options: request.options,
      species: sources.species,
    },
  );
  if (result === null) {
    throw new Error(`quick build could not create ${request.classRef}`);
  }
  return result.character;
}

/** Quick build picks from the class pools; the acceptance row names two spells,
 *  so install those two from the same pack by reference. */
function withWizardSpells(character: Character): Character {
  return {
    ...character,
    cantrips: [{ spell: `${SRD}/fire-bolt`, class: `${SRD}/wizard` }],
    spells: [
      {
        spell: `${SRD}/magic-missile`,
        class: `${SRD}/wizard`,
        prepared: true,
        inSpellbook: true,
      },
    ],
  };
}
