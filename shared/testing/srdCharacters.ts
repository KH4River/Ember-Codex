import type { CreationSources } from '../characters/creationSources';
import type { LevelUpApi } from '../characters/levelUpStore';
import { quickBuildCharacter } from '../characters/quickBuild';
import { saveCharacter } from '../characters/saveCharacter';
import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import { loadCharacter } from '../db/repositories/characters';
import {
  getSpeciesDetail,
  listClasses,
  listClassOptions,
  listCreationContent,
} from '../db/repositories/creation-choices';
import type { Character } from '../models/Character';
import { ensureSrdContent } from '../srd/ensureSrdContent';
import { NodeSqlitePort } from './node-sqlite.port';

export const srd = (slug: string) => `srd-5.2.1/${slug}`;

/** A database with the shipped content, read once, and characters built from it. */
export async function openSrd() {
  const port = new NodeSqlitePort();
  await port.open();
  await runMigrations(port, MIGRATIONS);
  await ensureSrdContent(port);
  const classes = await listClasses(port);
  const classOptions = Object.fromEntries(
    await Promise.all(
      classes.map(async ({ ref }) => [ref, await listClassOptions(port, ref)] as const),
    ),
  );
  const sources: CreationSources = {
    content: await listCreationContent(port),
    classes,
    classOptions,
    speciesDetail: await getSpeciesDetail(port, srd('dwarf')),
  };

  const api: LevelUpApi = {
    load: async (uuid) => (await loadCharacter(port, uuid)) ?? null,
    listClasses: async () => classes,
    listClassOptions: async (ref) => classOptions[ref],
    getSpeciesDetail: async (ref) => (await getSpeciesDetail(port, ref)) ?? null,
    listCreationContent: async () => sources.content,
    save: (character) => saveCharacter(port, character),
  };

  /** A level 1 character of the class, saved and read back. */
  async function built(
    classSlug: string,
    speciesSlug = 'dwarf',
    variantSlug: string | null = null,
  ): Promise<Character> {
    let variantRef: string | null = null;
    if (variantSlug !== null) variantRef = srd(variantSlug);
    const result = quickBuildCharacter(
      {
        uuid: crypto.randomUUID(),
        name: classSlug,
        classRef: srd(classSlug),
        speciesRef: srd(speciesSlug),
        variantRef,
      },
      {
        classes,
        content: sources.content,
        options: classOptions[srd(classSlug)],
        species: await api.getSpeciesDetail(srd(speciesSlug)),
        spellLists: classOptions,
      },
    )!;
    return stored(result.character);
  }

  async function stored(character: Character): Promise<Character> {
    return (await loadCharacter(port, await saveCharacter(port, character)))!;
  }

  return { port, sources, api, built, stored };
}
