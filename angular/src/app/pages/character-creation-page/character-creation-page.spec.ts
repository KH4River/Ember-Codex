import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import type { ClassChoice, SpellChoice } from '@/models/Character';
import { CharactersService } from '@/characters/characters.service';

import { CharacterCreationPage } from './character-creation-page';

/** The pack read never answers, which is the state the first paint must
 *  survive. */
const pending = <T>(): Promise<T> => new Promise<T>(() => undefined);

const pendingCharacters = {
  listOrigins: () => pending(),
  listClasses: () => pending(),
  listCreationContent: () => pending(),
  listPremades: () => pending(),
};

const fighter: ClassChoice = {
  ref: 'test/fighter',
  name: 'Fighter',
  hitDie: 10,
  savingThrows: ['STR', 'CON'],
  skills: [],
  tools: [],
  skillChoice: null,
  toolChoice: null,
  subclasses: [],
  grantSlots: [],
  cantripCounts: [],
  preparedCounts: [],
  spellSlots: [],
  slotRecovery: null,
  masteryCategories: [],
  armourTypes: [],
  multiclassPrereqs: [],
  spellcastingAbility: null,
  castingProgression: 'none',
  weaponCategories: [],
  features: [],
};

const skillful: ClassChoice = {
  ...fighter,
  features: [
    {
      ref: 'test/skillful',
      name: 'Skillful',
      description: '',
      level: 1,
      grantedSpells: [],
      choices: [
        {
          key: 'skill',
          kind: 'skill',
          choose: 1,
          counts: [],
          options: [
            { kind: 'skill', ref: 'test/arcana', name: 'Arcana', description: null, text: null },
          ],
        },
      ],
    },
  ],
};

const arcanaPick = {
  feature: 'test/skillful',
  choiceKey: 'skill',
  pickNo: 1,
  payload: { skill: 'test/arcana' },
};

describe('CharacterCreationPage', () => {
  let component: CharacterCreationPage;
  let fixture: ComponentFixture<CharacterCreationPage>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CharacterCreationPage],
      providers: [
        provideRouter([]),
        { provide: CharactersService, useValue: pendingCharacters },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(CharacterCreationPage);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('asks how to build before showing the creation steps', () => {
    expect(component.choosingMode()).toBe(true);
    expect(component.showSteps()).toBe(false);
  });

  it('paints the start choice before the pack read resolves', () => {
    const element = fixture.nativeElement as HTMLElement;

    expect(element.textContent).not.toContain('Loading');
    const stepByStep = Array.from(element.querySelectorAll('button')).find((button) =>
      (button.textContent ?? '').includes('Build step by step'),
    );
    expect(stepByStep).toBeDefined();
    expect(stepByStep!.disabled).toBe(false);

    stepByStep!.click();
    fixture.detectChanges();

    expect(component.choosingMode()).toBe(false);
    // The rules step is the first tab now; the class step follows it.
    expect(element.querySelector('app-character-creator-rules')).not.toBeNull();
  });

  it('opens the steps when step by step is chosen', () => {
    component.chooseMode('step-by-step');

    expect(component.choosingMode()).toBe(false);
    expect(component.showSteps()).toBe(true);
  });

  it('keeps the steps closed until quick build produces a character', () => {
    component.chooseMode('quick-build');

    expect(component.showSteps()).toBe(false);
  });

  it('skips the choice when editing a stored character', async () => {
    fixture.componentRef.setInput('uuid', 'stored-character');
    await fixture.whenStable();

    expect(component.choosingMode()).toBe(false);
    expect(component.showSteps()).toBe(true);
  });

  it('leaves out the spell section for a class that casts none', () => {
    setClass(component, fighter);

    expect(component.showsSpells(entryFor(fighter))).toBe(false);
  });

  it('shows the spell section once the class has spells', () => {
    const wizard: ClassChoice = {
      ...fighter,
      ref: 'test/wizard',
      name: 'Wizard',
      cantripCounts: [{ level: 1, count: 3 }],
      preparedCounts: [{ level: 1, maxPrepared: 4 }],
      spellSlots: [{ level: 1, slotLevel: 1, count: 2 }],
      spellcastingAbility: 'INT',
      castingProgression: 'full',
      weaponCategories: [],
      features: [],
    };
    setClass(component, wizard);

    expect(component.showsSpells(entryFor(wizard))).toBe(true);
  });

  it('offers another class list once the prepared pool opens', () => {
    const spell = (ref: string, level: number): SpellChoice => ({
      ref,
      name: ref,
      level,
      school: 'evocation',
      ritual: false,
      concentration: false,
      castingTime: '1 action',
      range: '60 feet',
      duration: 'Instantaneous',
      components: 'V, S',
      description: null,
    });
    const bard: ClassChoice = {
      ...fighter,
      ref: 'test/bard',
      name: 'Bard',
      spellcastingAbility: 'CHA',
      castingProgression: 'full',
    };
    const cleric: ClassChoice = {
      ...fighter,
      ref: 'test/cleric',
      name: 'Cleric',
      spellcastingAbility: 'WIS',
      castingProgression: 'full',
    };
    component.classes.set([bard, cleric]);
    component.classOptions.set({
      'test/bard': {
        feats: [],
        weapons: [],
        spells: [spell('test/vicious-mockery', 0)],
        preparedPool: [{ level: 10, classRef: 'test/cleric' }],
      },
      'test/cleric': {
        feats: [],
        weapons: [],
        spells: [spell('test/sacred-flame', 0), spell('test/guiding-bolt', 1)],
      },
    });

    const atNine = component.spellOptionsFor({ class: 'test/bard', level: 9, subclass: null });
    expect(atNine.spells.map((entry) => entry.ref)).not.toContain('test/guiding-bolt');

    const atTen = component.spellOptionsFor({ class: 'test/bard', level: 10, subclass: null });
    expect(atTen.spells.map((entry) => entry.ref)).toContain('test/guiding-bolt');
  });

  it('keeps the spell section when a subclass grants a spell', () => {
    const spellblade: ClassChoice = {
      ...fighter,
      subclasses: [
        {
          ref: 'test/spellblade',
          name: 'Spellblade',
          unlockLevel: 1,
          skills: [],
          tools: [],
          grantedSpells: [
            { spell: 'test/shield', name: 'Shield', grantLevel: 1, replaceable: false },
          ],
          spellcastingAbility: 'INT',
          cantripCounts: [],
          preparedCounts: [],
          spellSlots: [],
          spells: [],
        },
      ],
    };
    setClass(component, spellblade);
    component.character.update((character) => ({
      ...character,
      classes: [entryFor(spellblade, 'test/spellblade')],
    }));

    expect(component.showsSpells(entryFor(spellblade, 'test/spellblade'))).toBe(true);
  });

  it('shows the spell section when the chosen subclass casts', () => {
    const eldritchKnight: ClassChoice = {
      ...fighter,
      subclasses: [
        {
          ref: 'test/eldritch-knight',
          name: 'Eldritch Knight',
          unlockLevel: 3,
          skills: [],
          tools: [],
          grantedSpells: [],
          spellcastingAbility: 'INT',
          cantripCounts: [{ level: 3, count: 2 }],
          preparedCounts: [{ level: 3, maxPrepared: 3 }],
          spellSlots: [{ level: 3, slotLevel: 1, count: 2 }],
          spells: [],
        },
      ],
    };
    setClass(component, eldritchKnight);
    component.character.update((character) => ({
      ...character,
      classes: [{ class: eldritchKnight.ref, level: 3, subclass: 'test/eldritch-knight' }],
    }));

    const entry = { class: eldritchKnight.ref, level: 3, subclass: 'test/eldritch-knight' };
    expect(component.showsSpells(entry)).toBe(true);
  });

  it('names the unresolved choices on the save button', async () => {
    component.character.update((character) => ({
      ...character,
      startingOptions: ['test/missing-kit'],
    }));
    await fixture.whenStable();

    expect(component.softFindings()).toContain(
      'the starting package "test/missing-kit" is not installed',
    );
    expect(component.saveLabel()).toBe('Save with unresolved choices');
  });

  it('keeps a soft finding out of the blockers until strict rules are on', async () => {
    component.character.update((character) => ({
      ...character,
      startingOptions: ['test/missing-kit'],
    }));
    await fixture.whenStable();

    expect(component.missing()).not.toContain(
      'the starting package "test/missing-kit" is not installed',
    );

    component.creationRules.update((rules) => ({ ...rules, strictRules: true }));
    await fixture.whenStable();

    expect(component.missing()).toContain(
      'the starting package "test/missing-kit" is not installed',
    );
  });

  it('labels a clean save plainly', () => {
    expect(component.saveLabel()).toBe('Save character');
  });

  it('keeps the species Origin feat when the background feat changes', () => {
    component.character.update((character) => ({
      ...character,
      originFeats: [{ feat: 'pack/tough', origin: 'species' }],
    }));

    component.updateOriginFeats([{ feat: 'pack/alert', origin: 'background' }]);

    expect(component.character().originFeats).toEqual([
      { feat: 'pack/tough', origin: 'species' },
      { feat: 'pack/alert', origin: 'background' },
    ]);
  });

  it('writes a feature choice into the skill rows', async () => {
    setClass(component, skillful);

    component.updateFeatureChoices([arcanaPick]);
    await fixture.whenStable();

    expect(component.character().skills).toContainEqual({
      skill: 'test/arcana',
      proficient: true,
      expertise: false,
    });
  });

  it('drops a feature choice and its projected skill when the class goes', async () => {
    setClass(component, skillful);
    component.updateFeatureChoices([arcanaPick]);
    await fixture.whenStable();
    const rogue: ClassChoice = { ...fighter, ref: 'test/rogue', name: 'Rogue', features: [] };
    component.classes.set([skillful, rogue]);

    component.updateClassAt(0, rogue);
    await fixture.whenStable();

    expect(component.character().featureChoices).toEqual([]);
    expect(component.character().skills.map((entry) => entry.skill)).not.toContain(
      'test/arcana',
    );
    expect(component.featureWarnings()).toEqual([]);
  });

  it('keeps a legal feature choice through a level change', async () => {
    setClass(component, skillful);
    component.updateFeatureChoices([arcanaPick]);
    await fixture.whenStable();

    component.updateClassLevelAt(0, 2);
    await fixture.whenStable();

    expect(component.character().featureChoices).toEqual([arcanaPick]);
    expect(component.character().skills.map((entry) => entry.skill)).toContain(
      'test/arcana',
    );
  });

  it('raises expertise from a skill_expertise pick and lowers it again', async () => {
    const expertiseClass: ClassChoice = {
      ...fighter,
      features: [
        {
          ref: 'test/expertise',
          name: 'Expertise',
          description: '',
          level: 1,
          grantedSpells: [],
          choices: [
            { key: 'expertise', kind: 'skill_expertise', choose: 1, counts: [], options: [] },
          ],
        },
      ],
    };
    setClass(component, expertiseClass);
    component.character.update((character) => ({
      ...character,
      skills: [{ skill: 'test/stealth', proficient: true, expertise: false }],
    }));
    const pick = {
      feature: 'test/expertise',
      choiceKey: 'expertise',
      pickNo: 1,
      payload: { skill: 'test/stealth' },
    };

    component.updateFeatureChoices([pick]);
    await fixture.whenStable();
    expect(component.character().skills).toContainEqual({
      skill: 'test/stealth',
      proficient: true,
      expertise: true,
    });

    component.updateFeatureChoices([]);
    await fixture.whenStable();
    expect(component.character().skills).toContainEqual({
      skill: 'test/stealth',
      proficient: true,
      expertise: false,
    });
  });

  it('opens the choices of the child feature an option names', async () => {
    const child = {
      ref: 'test/thaumaturge',
      name: 'Thaumaturge',
      description: '',
      level: 1,
      grantedSpells: [],
      choices: [
        { key: 'cantrip', kind: 'spell', choose: 1, counts: [], options: [] },
      ],
    };
    const orderClass: ClassChoice = {
      ...fighter,
      features: [
        {
          ref: 'test/divine-order',
          name: 'Divine Order',
          description: '',
          level: 1,
          grantedSpells: [],
          choices: [
            {
              key: 'order',
              kind: 'feature_option',
              choose: 1,
              counts: [],
              options: [
                {
                  kind: 'feature_option',
                  ref: 'test/thaumaturge',
                  name: 'Thaumaturge',
                  description: null,
                  text: null,
                },
              ],
            },
          ],
          options: [child],
        },
      ],
    };
    setClass(component, orderClass);
    const orderPick = {
      feature: 'test/divine-order',
      choiceKey: 'order',
      pickNo: 1,
      payload: { feature: 'test/thaumaturge' },
    };

    component.updateFeatureChoices([orderPick]);
    await fixture.whenStable();
    expect(component.featureWarnings()).toContainEqual(
      expect.stringContaining('the choice "cantrip" on Thaumaturge needs 1 pick(s)'),
    );

    component.updateFeatureChoices([
      orderPick,
      {
        feature: 'test/thaumaturge',
        choiceKey: 'cantrip',
        pickNo: 1,
        payload: { spell: 'test/sacred-flame' },
      },
    ]);
    await fixture.whenStable();
    expect(component.featureWarnings()).toEqual([]);
  });

  it('projects a feature spell pick into the character cantrips', async () => {
    const child = {
      ref: 'test/thaumaturge',
      name: 'Thaumaturge',
      description: '',
      level: 1,
      grantedSpells: [],
      choices: [
        { key: 'cantrip', kind: 'spell', choose: 1, counts: [], options: [] },
      ],
    };
    const orderClass: ClassChoice = {
      ...fighter,
      ref: 'test/cleric',
      name: 'Cleric',
      features: [
        {
          ref: 'test/divine-order',
          name: 'Divine Order',
          description: '',
          level: 1,
          grantedSpells: [],
          choices: [
            {
              key: 'order',
              kind: 'feature_option',
              choose: 1,
              counts: [],
              options: [
                {
                  kind: 'feature_option',
                  ref: 'test/thaumaturge',
                  name: 'Thaumaturge',
                  description: null,
                  text: null,
                },
              ],
            },
          ],
          options: [child],
        },
      ],
    };
    setClass(component, orderClass);
    component.classOptions.set({
      'test/cleric': {
        feats: [],
        weapons: [],
        spells: [
          {
            ref: 'test/sacred-flame',
            name: 'Sacred Flame',
            level: 0,
            school: 'evocation',
            ritual: false,
            concentration: false,
            castingTime: '1 action',
            range: '60 feet',
            duration: 'Instantaneous',
            components: 'V, S',
            description: null,
          },
        ],
      },
    });
    const orderPick = {
      feature: 'test/divine-order',
      choiceKey: 'order',
      pickNo: 1,
      payload: { feature: 'test/thaumaturge' },
    };
    const cantripPick = {
      feature: 'test/thaumaturge',
      choiceKey: 'cantrip',
      pickNo: 1,
      payload: { spell: 'test/sacred-flame' },
    };

    component.updateFeatureChoices([orderPick, cantripPick]);
    await fixture.whenStable();

    expect(component.character().cantrips).toEqual([
      { spell: 'test/sacred-flame', class: 'test/cleric', granted: true },
    ]);

    component.updateFeatureChoices([orderPick]);
    await fixture.whenStable();

    expect(component.character().cantrips).toEqual([]);
  });

  it('does not offer a class feature above the class level', async () => {
    const late: ClassChoice = {
      ...fighter,
      features: [
        {
          ref: 'test/capstone',
          name: 'Capstone',
          description: '',
          level: 18,
          grantedSpells: [],
        },
      ],
    };
    setClass(component, late);

    expect(component.classTextFor(entryFor(late)).map((feature) => feature.ref)).toEqual([]);
  });
});

function entryFor(choice: ClassChoice, subclass: string | null = null) {
  return { class: choice.ref, level: 1, subclass };
}

function setClass(
  component: CharacterCreationPage,
  choice: ClassChoice,
): void {
  component.classes.set([choice]);
  component.character.update((character) => ({
    ...character,
    classes: [entryFor(choice)],
  }));
}

