import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import {
  getSpeciesDetail,
  listClasses,
  listClassOptions,
  listCreationContent,
  listPremades,
} from '../db/repositories/creation-choices';
import { NodeSqlitePort } from '../testing/node-sqlite.port';
import { exportPack } from '../packs/exportPack';
import { abilityScoreProblems } from '../characters/abilityScores';
import { equipmentProblems } from '../characters/equipment';
import {
  featureChoiceProblems,
  type FeatureScope,
} from '../characters/featureChoices';
import { buildGrantPlan, grantPlanProblems } from '../characters/grants';
import { buildProficiencyPlanFor, proficiencyProblems } from '../characters/proficiencies';
import type { Character } from '../models/Character';
import { quickBuildCharacter } from '../characters/quickBuild';
import { buildSpellPlan, spellPlanProblems } from '../characters/spells';
import { expectedCount } from '../characters/featureChoices';

import { ensureSrdContent } from './ensureSrdContent';
import { saveCharacter } from '../characters/saveCharacter';
import { loadSheet } from '../db/repositories/sheet';
import { abilityModifier, deriveSheet, effectiveAbilityScore } from '../characters/derive';
import { resourceMax, resourceTotal } from '../characters/combat';

/** What the feature and feat picks already give, apart from the class picks. */
function pickedProficiencies(character: Character) {
  const payloads = character.featureChoices.map((pick) => pick.payload);
  return {
    skills: payloads.flatMap((payload) => ('skill' in payload ? [payload.skill] : [])),
    tools: payloads.flatMap((payload) => ('tool' in payload ? [payload.tool] : [])),
  };
}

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
      const species = await getSpeciesDetail(port, premade.species);
      const result = quickBuildCharacter(
        {
          uuid: '8b1f0000-0000-4000-8000-000000000010',
          name: premade.name,
          classRef: premade.class,
          speciesRef: premade.species,
          variantRef: premade.variant,
          backgroundRef: premade.background,
        },
        { classes, content, options, species },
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
          pickedProficiencies(character),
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

      const speciesFeatures = species?.variants.find(
        (entry) => entry.ref === premade.variant,
      );
      const scopes: FeatureScope[] = [
        ...(classChoice.features ?? [])
          .filter((feature) => feature.level === null || feature.level <= 1)
          .map((feature) => ({ feature, level: 1 })),
        ...(background?.features ?? []).map((feature) => ({ feature, level: 1 })),
        ...(species?.features ?? []).map((feature) => ({ feature, level: 1 })),
        ...(speciesFeatures?.features ?? []).map((feature) => ({ feature, level: 1 })),
      ];
      expect(featureChoiceProblems(character, scopes).warnings, premade.name).toEqual([]);
      expect(equipmentProblems(character, content), premade.name).toEqual([]);

      if (classChoice.spellcastingAbility !== null) {
        const plan = buildSpellPlan(classChoice, 1);
        expect(
          spellPlanProblems(plan, character.spells, character.cantrips, classChoice.ref),
          premade.name,
        ).toEqual([]);
      }
    }
  });

  it('gives the Wizard a book of six at level 1 and eight at level 2', async () => {
    const classes = await listClasses(port);
    const wizard = classes.find((entry) => entry.ref === 'srd-5.2.1/wizard');
    if (wizard === undefined) throw new Error('the SRD pack has no wizard');
    const feature = (wizard.features ?? []).find((entry) =>
      (entry.choices ?? []).some((choice) => choice.kind === 'spellbook'),
    );
    const book = (feature?.choices ?? []).find(
      (choice) => choice.kind === 'spellbook',
    );
    if (book === undefined) throw new Error('the SRD wizard has no spellbook choice');

    expect(expectedCount(book, 1)).toBe(6);
    expect(expectedCount(book, 2)).toBe(8);

    const content = await listCreationContent(port);
    const options = await listClassOptions(port, wizard.ref);
    const species = await getSpeciesDetail(port, 'srd-5.2.1/human');
    const result = quickBuildCharacter(
      {
        uuid: '8b1f0000-0000-4000-8000-000000000011',
        name: 'Book Test',
        classRef: wizard.ref,
        speciesRef: 'srd-5.2.1/human',
        backgroundRef: 'srd-5.2.1/soldier',
      },
      { classes, content, options, species },
    );
    if (result === null) throw new Error('the wizard did not build');

    expect(result.character.spells).toHaveLength(4);
    for (const row of result.character.spells) {
      expect(row.prepared).toBe(true);
      expect(row.inSpellbook).toBe(true);
    }
  });

  it('seed a Monk focus pool and a Barbarian Rage as resources', async () => {
    const classes = await listClasses(port);
    const content = await listCreationContent(port);
    const species = await getSpeciesDetail(port, 'srd-5.2.1/human');

    const build = async (classRef: string, name: string) => {
      const options = await listClassOptions(port, classRef);
      const result = quickBuildCharacter(
        {
          uuid: crypto.randomUUID(),
          name,
          classRef,
          speciesRef: 'srd-5.2.1/human',
          backgroundRef: 'srd-5.2.1/soldier',
        },
        { classes, content, options, species },
      );
      if (result === null) throw new Error(`${name} did not build`);
      return result.character;
    };

    const monk = await build('srd-5.2.1/monk', 'Focus Test');
    monk.classes = monk.classes.map((entry) => ({ ...entry, level: 2 }));
    await saveCharacter(port, monk);
    const monkSheet = await loadSheet(port, monk.uuid);
    const focus = monkSheet?.resources.find(
      (entry) => entry.ref === 'srd-5.2.1/focus-points',
    );
    if (focus === undefined) throw new Error('the Monk has no focus pool');
    if (monkSheet === undefined) throw new Error('the Monk sheet did not load');

    expect(
      resourceMax(focus.terms, {
        characterLevel: 2,
        classLevel: (ref) => (ref === 'srd-5.2.1/monk' ? 2 : 0),
        abilityModifier: () => 0,
        proficiencyBonus: 2,
      }),
    ).toBe(2);
    expect(focus.recovery).toEqual([
      { event: 'initiative', fromLevel: 15, upTo: 4 },
      { event: 'long_rest' },
      { event: 'short_rest' },
    ]);
    const score = (code: 'DEX' | 'WIS'): number =>
      effectiveAbilityScore(monkSheet.character, code, monkSheet.effects);
    expect(deriveSheet(monkSheet).armourClass).toBe(
      10 + abilityModifier(score('DEX')) + abilityModifier(score('WIS')),
    );

    const barbarian = await build('srd-5.2.1/barbarian', 'Rage Test');
    await saveCharacter(port, barbarian);
    const barbarianSheet = await loadSheet(port, barbarian.uuid);
    const rage = barbarianSheet?.resources.find(
      (entry) => entry.ref === 'srd-5.2.1/rage',
    );
    if (rage === undefined) throw new Error('the Barbarian has no Rage');

    expect(rage.manual).toBe(false);
    expect(rage.maxByLevel).toEqual([
      { level: 1, max: 2 },
      { level: 3, max: 3 },
      { level: 6, max: 4 },
      { level: 12, max: 5 },
      { level: 17, max: 6 },
    ]);
    expect(
      resourceTotal(rage, {
        characterLevel: 1,
        classLevel: (ref) => (ref === 'srd-5.2.1/barbarian' ? 1 : 0),
        abilityModifier: () => 0,
        proficiencyBonus: 2,
      }),
    ).toBe(2);
    expect(rage.recovery).toEqual([
      { event: 'long_rest' },
      { event: 'short_rest', amount: 1 },
    ]);
  });

  it('offers the Warlock the invocations the SRD lists', async () => {
    const options = await listClassOptions(port, 'srd-5.2.1/warlock');
    expect(options.invocations).toHaveLength(28);
    expect(
      (options.invocations ?? []).find(
        (entry) => entry.ref === 'srd-5.2.1/pact-of-the-blade',
      )?.minLevel,
    ).toBe(1);

    const classes = await listClasses(port);
    const warlock = classes.find((entry) => entry.ref === 'srd-5.2.1/warlock');
    const feature = warlock?.features.find(
      (entry) => entry.ref === 'srd-5.2.1/warlock-eldritch-invocations',
    );
    const offered = feature?.choices?.find((choice) => choice.kind === 'invocation');
    expect(offered?.options).toHaveLength(28);
  });

  it('shows a level-1 Fighter only the resource its own class grants', async () => {
    const classes = await listClasses(port);
    const content = await listCreationContent(port);
    const options = await listClassOptions(port, 'srd-5.2.1/fighter');
    const species = await getSpeciesDetail(port, 'srd-5.2.1/human');
    const result = quickBuildCharacter(
      {
        uuid: crypto.randomUUID(),
        name: 'Fighter Test',
        classRef: 'srd-5.2.1/fighter',
        speciesRef: 'srd-5.2.1/human',
        backgroundRef: 'srd-5.2.1/soldier',
      },
      { classes, content, options, species },
    );
    if (result === null) throw new Error('the fighter did not build');
    await saveCharacter(port, result.character);

    const sheet = await loadSheet(port, result.character.uuid);
    expect(sheet?.resources.map((entry) => entry.ref)).toEqual([
      'srd-5.2.1/second-wind',
    ]);
    const secondWind = sheet?.resources[0];
    if (secondWind === undefined) throw new Error('Second Wind did not load');
    expect(secondWind.manual).toBe(false);
    expect(secondWind.level).toBe(1);
    expect(
      resourceTotal(secondWind, {
        characterLevel: 1,
        classLevel: (ref) => (ref === 'srd-5.2.1/fighter' ? 1 : 0),
        abilityModifier: () => 0,
        proficiencyBonus: 2,
      }),
    ).toBe(2);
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
