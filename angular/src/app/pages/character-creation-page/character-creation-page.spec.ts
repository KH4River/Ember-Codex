import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import type { ClassChoice, ClassOptions, SpellChoice } from '@/models/Character';
import { emptyContent } from '@/characters/creationSources';
import type { CreationApi } from '@/characters/creationStore';
import { CharactersService } from '@/characters/characters.service';

import { CharacterCreationPage } from './character-creation-page';

/** The pack read never answers, which is the state the first paint must
 *  survive. */
const pending = <T>(): Promise<T> => new Promise<T>(() => undefined);

/** What the page reads; a test swaps in the rows it needs. */
let characters: Partial<CreationApi> = {};

const silent: Partial<CreationApi> = {
  load: () => pending(),
  listOrigins: () => pending(),
  listClasses: () => pending(),
  listCreationContent: () => pending(),
  listPremades: () => pending(),
  listClassOptions: () => pending(),
  getSpeciesDetail: () => pending(),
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

  /** The store's reads are plain promises, which stability does not wait for. */
  async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  async function create(): Promise<void> {
    fixture = TestBed.createComponent(CharacterCreationPage);
    component = fixture.componentInstance;
    await fixture.whenStable();
    await settle();
  }

  beforeEach(async () => {
    localStorage.clear();
    characters = { ...silent };
    await TestBed.configureTestingModule({
      imports: [CharacterCreationPage],
      providers: [
        provideRouter([]),
        { provide: CharactersService, useFactory: () => characters },
      ],
    }).compileComponents();
    await create();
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

  it('puts the build form away once it has made a character', async () => {
    const element = fixture.nativeElement as HTMLElement;
    component.chooseMode('quick-build');
    fixture.detectChanges();
    expect(element.querySelector('app-character-creator-quick-build')).not.toBeNull();

    const store = component.store();
    const live = store.state;
    vi.spyOn(store, 'state').mockImplementation(() => ({ ...live(), hasGenerated: true }));
    (component as unknown as { changes: { set(n: number): void } }).changes.set(-1);
    fixture.detectChanges();
    expect(element.querySelector('app-character-creator-quick-build')).toBeNull();

    element.querySelector<HTMLElement>('.build-again')!.click();
    fixture.detectChanges();
    expect(element.querySelector('app-character-creator-quick-build')).not.toBeNull();
  });

  it('skips the choice when editing a stored character', async () => {
    fixture.componentRef.setInput('uuid', 'stored-character');
    await fixture.whenStable();

    expect(component.choosingMode()).toBe(false);
    expect(component.showSteps()).toBe(true);
  });

  it('leaves out the spell section for a class that casts none', async () => {
    await setClass(fighter);

    expect(component.showsSpells(entryFor(fighter))).toBe(false);
  });

  it('shows the spell section once the class has spells', async () => {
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
    await setClass(wizard);

    expect(component.showsSpells(entryFor(wizard))).toBe(true);
  });

  it('offers another class list once the prepared pool opens', async () => {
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
      dealsDamage: false,
      attackRoll: false,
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
    const lists: Record<string, ClassOptions> = {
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
    };
    await withClasses([bard, cleric], async (ref) => lists[ref]);

    const atNine = component.spellOptionsFor({ class: 'test/bard', level: 9, subclass: null });
    expect(atNine.spells.map((entry) => entry.ref)).not.toContain('test/guiding-bolt');

    const atTen = component.spellOptionsFor({ class: 'test/bard', level: 10, subclass: null });
    expect(atTen.spells.map((entry) => entry.ref)).toContain('test/guiding-bolt');
  });

  it('keeps the spell section when a subclass grants a spell', async () => {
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
    await setClass(spellblade, 'test/spellblade');

    expect(component.showsSpells(entryFor(spellblade, 'test/spellblade'))).toBe(true);
  });

  it('shows the spell section when the chosen subclass casts', async () => {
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
    await setClass(eldritchKnight);
    component.store().edit((character) => ({
      ...character,
      classes: [{ class: eldritchKnight.ref, level: 3, subclass: 'test/eldritch-knight' }],
    }));

    const entry = { class: eldritchKnight.ref, level: 3, subclass: 'test/eldritch-knight' };
    expect(component.showsSpells(entry)).toBe(true);
  });

  it('names the unresolved choices on the save button', async () => {
    component.store().edit((character) => ({
      ...character,
      startingOptions: ['test/missing-kit'],
    }));
    await fixture.whenStable();

    expect(component.softFindings()).toContain(
      'the starting package "test/missing-kit" is not installed',
    );
    expect(component.saveLabel()).toBe('Save with unresolved choices');
  });

  it('labels a clean save plainly', () => {
    expect(component.saveLabel()).toBe('Save character');
  });

  it('writes a feature choice into the skill rows', async () => {
    await setClass(skillful);

    component.updateFeatureChoices([arcanaPick]);
    await fixture.whenStable();

    expect(component.character().skills).toContainEqual({
      skill: 'test/arcana',
      proficient: true,
      expertise: false,
    });
  });


  /** Installs the classes and lets the page read them. */
  async function withClasses(
    classes: ClassChoice[],
    listClassOptions = async (_ref: string): Promise<ClassOptions> => ({
      feats: [],
      weapons: [],
      spells: [],
    }),
  ): Promise<void> {
    fixture.destroy();
    localStorage.clear();
    // The injector keeps the first object, so the rows go into it.
    Object.assign(characters, {
      listOrigins: async () => ({ species: [], backgrounds: [] }),
      listClasses: async () => classes,
      listCreationContent: async () => emptyContent(),
      listPremades: async () => [],
      listClassOptions,
    });
    await create();
    component.store().edit((character) => ({
      ...character,
      classes: classes.map((entry) => entryFor(entry)),
    }));
    await settle();
  }

  async function setClass(choice: ClassChoice, subclass: string | null = null): Promise<void> {
    await withClasses([choice]);
    component.store().edit((character) => ({
      ...character,
      classes: [entryFor(choice, subclass)],
    }));
    await settle();
  }
});

function entryFor(choice: ClassChoice, subclass: string | null = null) {
  return { class: choice.ref, level: 1, subclass };
}
