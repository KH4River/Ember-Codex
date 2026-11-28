import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import {
  listClasses,
  listClassOptions,
  listCreationContent,
  listPremades,
} from '../db/repositories/creation-choices';
import { NodeSqlitePort } from '../testing/node-sqlite.port';
import { exportPack } from '../packs/exportPack';
import { abilityScoreProblems } from '../characters/abilityScores';
import { abilityModifier, effectiveAbilityScore } from '../characters/derive';
import { buildGrantPlan, grantPlanProblems } from '../characters/grants';
import { buildProficiencyPlanFor, proficiencyProblems } from '../characters/proficiencies';
import { quickBuildCharacter } from '../characters/quickBuild';
import { buildSpellPlan, spellPlanProblems } from '../characters/spells';

import { ensureSrdContent } from './ensureSrdContent';

/** The starter pack is a format test as much as a content test: every premade
 *  must expand into a character the creation page would let the player save. */
describe('starter premades', () => {
  let port: NodeSqlitePort;

  beforeEach(async () => {
    port = new NodeSqlitePort();
    await port.open();
    await runMigrations(port, MIGRATIONS);
    await ensureSrdContent(port);
  });

  afterEach(async () => {
    await port.close();
  });

  it('expands every starter premade into a save-ready level-1 character', async () => {
    const premades = await listPremades(port);
    const classes = await listClasses(port);
    const content = await listCreationContent(port);

    expect(premades.length).toBeGreaterThan(0);

    for (const premade of premades) {
      const options = await listClassOptions(port, premade.class);
      const result = quickBuildCharacter(
        {
          uuid: '8b1f0000-0000-4000-8000-000000000010',
          name: premade.name,
          classRef: premade.class,
          speciesRef: premade.species,
          variantRef: premade.variant,
          backgroundRef: premade.background,
        },
        { classes, content, options },
      );

      expect(result, premade.name).not.toBeNull();
      const character = result!.character;
      const classChoice = classes.find((entry) => entry.ref === premade.class);
      if (classChoice === undefined) throw new Error(`${premade.name} has no class`);

      const background = content.backgrounds.find(
        (entry) => entry.ref === premade.background,
      );
      const subclasses = character.classes
        .map((entry) =>
          classChoice.subclasses.find((candidate) => candidate.ref === entry.subclass),
        )
        .filter((entry) => entry !== undefined);

      expect(character.classes, premade.name).toEqual([
        { class: premade.class, level: 1, subclass: null },
      ]);
      expect(character.species, premade.name).toBe(premade.species);
      expect(character.variant, premade.name).toBe(premade.variant);
      expect(character.background, premade.name).toBe(premade.background);
      expect(character.hp.max, premade.name).toBeGreaterThan(0);
      expect(character.items.length, premade.name).toBeGreaterThan(0);

      expect(
        abilityScoreProblems(character, 'standard'),
        premade.name,
      ).toEqual([]);
      expect(
        proficiencyProblems(
          buildProficiencyPlanFor(background, [classChoice], subclasses),
          character,
        ),
        premade.name,
      ).toEqual([]);
      expect(
        grantPlanProblems(
          buildGrantPlan(character.classes, classes),
          character.grantPicks,
          character.asiBonuses,
        ),
        premade.name,
      ).toEqual([]);

      if (classChoice.spellcastingAbility !== null) {
        const plan = buildSpellPlan(
          classChoice,
          1,
          abilityModifier(
            effectiveAbilityScore(character, classChoice.spellcastingAbility),
          ),
        );
        expect(
          spellPlanProblems(plan, character.spells, character.cantrips, classChoice.ref),
          premade.name,
        ).toEqual([]);
      }
    }
  });

  it('exports the starters with qualified references and the baseline version', async () => {
    const exported = JSON.parse(await exportPack(port, 'ember-starters'));

    expect(exported.formatVersion).toBe(1);
    expect(exported.premades).toEqual([
      {
        key: 'ironhand',
        name: 'Bran Ironhand',
        description: 'A steady soldier who keeps the line when the road turns bad.',
        class: 'srd-5.2.1/fighter',
        species: 'srd-5.2.1/human',
        background: 'srd-5.2.1/soldier',
      },
      {
        key: 'nightshade',
        name: 'Lia Nightshade',
        description: 'A quick-handed High Elf who learned the city from its alleys.',
        class: 'srd-5.2.1/rogue',
        species: 'srd-5.2.1/elf',
        variant: 'srd-5.2.1/elven-lineage-high-elf',
        background: 'srd-5.2.1/criminal',
      },
      {
        key: 'stonefoot',
        name: 'Torgga Stonefoot',
        description: 'A dwarf who answers trouble with a shield and a short temper.',
        class: 'srd-5.2.1/barbarian',
        species: 'srd-5.2.1/dwarf',
        background: 'srd-5.2.1/soldier',
      },
    ]);
  });
});
