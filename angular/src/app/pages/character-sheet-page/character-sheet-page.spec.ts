import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { emptyCharacter } from '@/characters/emptyCharacter';
import type {
  ActionDetail,
  ActionStep,
  ActiveEffect,
  ConcentrationState,
  SheetData,
  SheetFeatureContent,
  SheetSpellContent,
} from '@/models/Sheet';
import { CharactersService } from '@/characters/characters.service';

import { CharacterSheetPage } from './character-sheet-page';

const characters = {
  loadSheet: vi.fn(async () => null),
  saveCombatState: vi.fn(async () => undefined),
};

const step = (overrides: Partial<ActionStep> = {}): ActionStep => ({
  kind: 'attack',
  label: '',
  ability: 'CHA',
  proficiency: 'weapon',
  bonus: 0,
  damageBonus: 0,
  dc: null,
  damage: [],
  dice: null,
  note: null,
  duration: null,
  condition: null,
  concentration: false,
  resource: null,
  amount: null,
  ...overrides,
});

const action = (overrides: Partial<ActionDetail> = {}): ActionDetail => ({
  ref: 'test/fate-bolt',
  key: 'fate-bolt',
  name: 'Fate Bolt',
  source: 'content',
  group: 'feature',
  activation: 'action',
  note: null,
  ownerKind: 'feature',
  owner: 'test/oracle',
  costs: [],
  steps: [],
  ...overrides,
});

const spell = (overrides: Partial<SheetSpellContent> = {}): SheetSpellContent => ({
  ref: 'test/spell',
  name: 'Spell',
  level: 1,
  school: 'evocation',
  ritual: false,
  concentration: false,
  castingTime: '1 action',
  range: '60 feet',
  duration: 'Instantaneous',
  components: 'V, S',
  description: null,
  classRef: 'test/mage',
  prepared: false,
  inSpellbook: false,
  granted: false,
  attack: null,
  save: null,
  damage: [],
  heal: null,
  scaling: [],
  ...overrides,
});

const feature = (overrides: Partial<SheetFeatureContent> = {}): SheetFeatureContent => ({
  ref: 'test/feature',
  name: 'Feature',
  description: null,
  ownerKind: 'class',
  owner: 'test/fighter',
  ownerName: 'Fighter',
  level: 1,
  ...overrides,
});

const emberVeil = (name: string): ActiveEffect => ({
  id: 1,
  spell: null,
  feature: null,
  item: null,
  name,
  durationKind: 'minutes',
  durationAmount: 1,
  remaining: 10,
  expiresOn: 'turn_end',
  concentration: true,
  note: null,
  startedRound: 0,
});

const concentrating = (name: string): ConcentrationState => ({
  spell: null,
  feature: null,
  item: null,
  name,
  startedRound: 0,
  durationKind: 'minutes',
  remaining: 10,
  note: null,
});

const sheetWith = (overrides: Partial<SheetData> = {}): SheetData => ({
  character: {
    ...emptyCharacter('test-uuid', 'Seer'),
    hp: { max: 10, current: 10, temp: 0 },
  },
  resources: [],
  actions: [],
  activeEffects: [],
  concentration: null,
  combat: {
    round: 0,
    turn: 0,
    active: false,
    deathSaveSuccesses: 0,
    deathSaveFailures: 0,
  },
  conditions: [],
  uses: [],
  spellSlots: [],
  rollLog: [],
  skills: [],
  classes: [],
  items: [],
  spells: [],
  features: [],
  effects: [],
  training: { armourTypes: [], weaponCategories: [], tools: [], languages: [] },
  speed: null,
  useDetails: [],
  spellSlotMax: [],
  ...overrides,
});

/** The sheet's decisions over its own state: an attack rolls its damage, a
 *  second concentration waits for the player, and a broken one takes its
 *  effect with it. */
describe('CharacterSheetPage', () => {
  let fixture: ComponentFixture<CharacterSheetPage>;
  let component: CharacterSheetPage;

  const open = (): void => {
    fixture = TestBed.createComponent(CharacterSheetPage);
    fixture.componentRef.setInput('uuid', 'test-uuid');
    component = fixture.componentInstance;
  };

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    await TestBed.configureTestingModule({
      imports: [CharacterSheetPage],
      providers: [
        provideRouter([]),
        { provide: CharactersService, useValue: characters },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    fixture.destroy();
    vi.useRealTimers();
  });

  const cards = (): string[] =>
    Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('.card-title'),
    ).map((title) => (title.textContent ?? '').trim());

  const show = (
    view: 'overview' | 'combat' | 'actions' | 'spells' | 'inventory' | 'features',
  ): void => {
    component.activeView.set(view);
    fixture.detectChanges();
  };

  it('shows one view at a time and each view holds its own cards', () => {
    open();
    component.sheet.set(sheetWith());
    fixture.detectChanges();

    show('overview');
    expect(cards()).toEqual(
      expect.arrayContaining(['Abilities', 'Hit points & armour', 'Passives', 'Roll log']),
    );
    expect(cards()).not.toContain('Turn');

    show('combat');
    expect(cards()).toEqual(
      expect.arrayContaining(['Turn', 'Concentration', 'Conditions', 'Active effects', 'Attacks']),
    );
    expect(cards()).not.toContain('Abilities');

    show('actions');
    expect(cards()).toEqual(
      expect.arrayContaining(['Resources', 'Uses', 'Spell slots', 'Actions']),
    );
    expect(cards()).not.toContain('Abilities');
    expect(cards()).not.toContain('Turn');

    show('spells');
    expect(cards()).toContain('Spells');
    expect(cards()).not.toContain('Turn');

    show('inventory');
    expect(cards()).toContain('Inventory');
    expect(cards()).not.toContain('Spells');

    show('features');
    expect(cards()).toEqual(
      expect.arrayContaining(['Features', 'Proficiencies', 'Identity', 'Experience']),
    );
    expect(cards()).not.toContain('Inventory');
  });

  it('leaves the manual overrides to the edit page, not the sheet', () => {
    open();
    component.sheet.set(sheetWith());
    show('overview');

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).not.toContain('Manual overrides');
    expect(text).not.toContain('Sheet settings');
  });

  it('opens the view named in the query parameter', async () => {
    const router = TestBed.inject(Router);
    await router.navigate([], { queryParams: { view: 'spells' } });

    open();
    component.sheet.set(sheetWith());
    fixture.detectChanges();

    expect(component.activeView()).toBe('spells');
    expect(cards()).toContain('Spells');
  });

  it('keeps the sheet state and the save timer when the view changes', () => {
    open();
    component.sheet.set(sheetWith());
    fixture.detectChanges();
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    document.documentElement.scrollTop = 500;

    component.selectView('actions');
    fixture.detectChanges();
    expect(component.activeView()).toBe('actions');
    expect(document.documentElement.scrollTop).toBe(0);

    component.damageAmount.set(3);
    component.takeDamage();
    vi.advanceTimersByTime(400);

    expect(component.sheet()?.character.hp.current).toBe(7);
    expect(characters.saveCombatState).toHaveBeenCalledTimes(1);
  });

  it('rolls an attack and its damage together', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const bolt = action({
      steps: [step({ damage: [{ dice: '1d8', type: 'force' }] })],
    });
    component.sheet.set(sheetWith({ actions: [bolt] }));
    component.rollStep(bolt, bolt.steps[0]);

    const log = component.sheet()?.rollLog ?? [];
    expect(log.map((entry) => entry.label)).toEqual([
      'Fate Bolt attack',
      'Fate Bolt damage',
    ]);
    expect(log[1].formula).toBe('1d8');
    expect(log[1].total).toBe(1);
  });

  it('waits for the player before replacing a concentration', () => {
    open();
    const veil = action({
      name: 'Sun Veil',
      steps: [step({ kind: 'apply_effect', label: 'Sun Veil', concentration: true })],
    });
    component.sheet.set(
      sheetWith({
        actions: [veil],
        concentration: concentrating('Ember Veil'),
        activeEffects: [emberVeil('Ember Veil')],
      }),
    );

    component.rollStep(veil, veil.steps[0]);
    expect(component.pendingReplace()?.action).toBe(veil);
    expect(component.sheet()?.concentration?.name).toBe('Ember Veil');
    expect(component.sheet()?.activeEffects).toHaveLength(1);

    component.confirmReplace();
    expect(component.sheet()?.concentration?.name).toBe('Sun Veil');
    expect(component.sheet()?.activeEffects.map((effect) => effect.name)).toEqual([
      'Sun Veil',
    ]);
    expect(component.pendingReplace()).toBeNull();
  });

  it('keeps the concentration when the player cancels', () => {
    open();
    const veil = action({
      name: 'Sun Veil',
      steps: [step({ kind: 'apply_effect', label: 'Sun Veil', concentration: true })],
    });
    component.sheet.set(
      sheetWith({ concentration: concentrating('Ember Veil') }),
    );

    component.rollStep(veil, veil.steps[0]);
    component.cancelReplace();
    expect(component.pendingReplace()).toBeNull();
    expect(component.sheet()?.concentration?.name).toBe('Ember Veil');
  });

  it('breaks a concentration and drops its effect when the save fails', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    component.sheet.set(
      sheetWith({
        concentration: concentrating('Ember Veil'),
        activeEffects: [emberVeil('Ember Veil')],
      }),
    );
    component.damageAmount.set(30);

    component.takeDamage();

    const sheet = component.sheet();
    expect(sheet?.concentration).toBeNull();
    expect(sheet?.activeEffects).toEqual([]);
    expect(sheet?.rollLog.some((entry) => entry.label.includes('Concentration broken'))).toBe(
      true,
    );
  });

  it('groups each spell once, by the way the character holds it', () => {
    open();
    component.sheet.set(
      sheetWith({
        spells: [
          spell({ name: 'Ember Bolt', prepared: true, inSpellbook: true }),
          spell({ name: 'Light', level: 0 }),
          spell({ name: 'Favoured Light', level: 0, granted: true, classRef: null }),
          spell({ name: 'Glyph', inSpellbook: true }),
        ],
      }),
    );

    const groups = component.spellGroups();
    expect(groups.map((group) => group.label)).toEqual([
      'Prepared',
      'Cantrips',
      'Spellbook',
      'Granted',
    ]);
    expect(groups.map((group) => group.rows.map((row) => row.name))).toEqual([
      ['Ember Bolt'],
      ['Light'],
      ['Glyph'],
      ['Favoured Light'],
    ]);
  });

  it('shows the level, the tags and one open description per spell row', () => {
    open();
    component.sheet.set(
      sheetWith({
        spells: [
          spell({
            ref: 'test/ember-bolt',
            name: 'Ember Bolt',
            prepared: true,
            concentration: true,
            ritual: true,
            components: 'V, S',
            description:
              'A bolt of ember.\n\nAt Higher Levels. The bolt grows by 1d6.',
          }),
          spell({ ref: 'test/light', name: 'Light', level: 0, description: 'Light text.' }),
        ],
      }),
    );
    show('spells');
    const element = fixture.nativeElement as HTMLElement;
    const heads = (): HTMLButtonElement[] =>
      Array.from(element.querySelectorAll<HTMLButtonElement>('.spell-head'));

    const levels = Array.from(element.querySelectorAll('.spell-level')).map((cell) =>
      (cell.textContent ?? '').trim(),
    );
    expect(levels).toEqual(['1', 'Cantrip']);
    for (const head of heads()) {
      expect(head.firstElementChild?.classList.contains('spell-level')).toBe(true);
    }

    const tags = Array.from(heads()[0].querySelectorAll('.spell-tag')).map((tag) =>
      (tag.textContent ?? '').trim(),
    );
    expect(tags).toEqual(['Concentration', 'Ritual', 'V, S']);

    expect(element.querySelector('.spell-detail')).toBeNull();
    heads()[0].click();
    fixture.detectChanges();
    expect(heads()[0].getAttribute('aria-expanded')).toBe('true');
    const detail = element.querySelector('.spell-detail');
    expect(detail?.textContent).toContain('A bolt of ember.');
    expect(detail?.querySelectorAll('.prose-section')).toHaveLength(2);
    expect(detail?.querySelector('.prose-label')?.textContent).toContain(
      'At Higher Levels',
    );

    heads()[1].click();
    fixture.detectChanges();
    expect(heads()[0].getAttribute('aria-expanded')).toBe('false');
    expect(element.querySelectorAll('.spell-detail')).toHaveLength(1);
  });

  it('collapses a feature and reads its prose as labelled sections', () => {
    open();
    component.sheet.set(
      sheetWith({
        features: [
          feature({
            description: 'The first rule.\n\nAt Higher Levels. The rule grows.',
          }),
        ],
      }),
    );
    show('features');
    const element = fixture.nativeElement as HTMLElement;
    const head = element.querySelector<HTMLButtonElement>('.feature-head');
    expect(head).not.toBeNull();
    expect(element.querySelector('.feature .prose')).toBeNull();

    head?.click();
    fixture.detectChanges();

    expect(head?.getAttribute('aria-expanded')).toBe('true');
    expect(element.querySelectorAll('.feature .prose-section')).toHaveLength(2);
    expect(element.querySelector('.feature .prose-label')?.textContent).toContain(
      'At Higher Levels',
    );
  });

  it('equips from the sheet, so the armour class reads the saved rows', () => {
    open();
    const character = {
      ...emptyCharacter('test-uuid', 'Seer'),
      hp: { max: 10, current: 10, temp: 0 },
      items: [{ item: 'test/chain', quantity: 1, equipped: false, attuned: false }],
    };
    component.sheet.set(
      sheetWith({
        character,
        items: [
          {
            ref: 'test/chain',
            name: 'Chain Shirt',
            weight: 20,
            costCp: 5000,
            requiresAttunement: false,
            isMagicalItem: false,
            hasEffects: false,
            armour: {
              type: 'medium',
              baseAc: 13,
              maxDexBonus: 2,
              stealthDisadvantage: false,
            },
            weapon: null,
          },
        ],
      }),
    );

    expect(component.derived()?.armourClass).toBe(10);
    component.toggleEquipped(component.inventoryRows()[0]);

    expect(component.sheet()?.character.items[0].equipped).toBe(true);
    expect(component.derived()?.armourClass).toBe(13);
    expect(component.carriedWeight()).toBe(20);
  });

  it('groups features by owner, class before subclass before origin', () => {
    open();
    component.sheet.set(
      sheetWith({
        features: [
          feature({
            ref: 'test/roadwise',
            name: 'Roadwise',
            ownerKind: 'background',
            owner: 'test/wayfarer',
            ownerName: 'Wayfarer',
            level: null,
          }),
          feature({ ref: 'test/second-wind', name: 'Second Wind' }),
          feature({
            ref: 'test/improved-critical',
            name: 'Improved Critical',
            ownerKind: 'subclass',
            owner: 'test/champion',
            ownerName: 'Champion',
            level: 3,
          }),
        ],
      }),
    );

    expect(component.featureGroups().map((group) => group.label)).toEqual([
      'Fighter',
      'Champion',
      'Wayfarer',
    ]);
  });

  it('shows the identity fields the player filled in and the XP mode', () => {
    open();
    const character = {
      ...emptyCharacter('test-uuid', 'Seer'),
      hp: { max: 10, current: 10, temp: 0 },
      experiencePoints: null,
      identity: {
        ...emptyCharacter('test-uuid', 'Seer').identity,
        alignment: 'Neutral',
        backstory: 'Raised by wolves.',
      },
    };
    component.sheet.set(sheetWith({ character }));

    expect(component.identityRows().map((row) => row.label)).toEqual([
      'Alignment',
      'Backstory',
    ]);
    expect(component.experienceText()).toBe('Milestone levelling');

    component.sheet.set(
      sheetWith({ character: { ...character, experiencePoints: 300 } }),
    );
    expect(component.experienceText()).toBe('300 XP');
  });

  it('warns when worn armour is outside the training list', () => {
    open();
    component.sheet.set(
      sheetWith({
        character: {
          ...emptyCharacter('test-uuid', 'Seer'),
          hp: { max: 10, current: 10, temp: 0 },
          items: [{ item: 'test/plate', quantity: 1, equipped: true, attuned: false }],
        },
        items: [
          {
            ref: 'test/plate',
            name: 'Plate',
            weight: 65,
            costCp: 150000,
            requiresAttunement: false,
            isMagicalItem: false,
            hasEffects: false,
            armour: {
              type: 'heavy',
              baseAc: 18,
              maxDexBonus: 0,
              stealthDisadvantage: true,
            },
            weapon: null,
          },
        ],
        training: {
          armourTypes: ['light'],
          weaponCategories: [],
          tools: [],
          languages: [],
        },
      }),
    );

    expect(component.untrainedArmour().map((row) => row.name)).toEqual(['Plate']);
  });

  it('spends one piece of ammunition per attack', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const bow = action({
      ref: 'weapon:test/bow',
      name: 'Shortbow',
      group: 'attack',
      ammunition: 'test/arrow',
      steps: [step({ damage: [{ dice: '1d6', type: 'piercing' }] })],
    });
    component.sheet.set(
      sheetWith({
        actions: [bow],
        character: {
          ...emptyCharacter('test-uuid', 'Seer'),
          hp: { max: 10, current: 10, temp: 0 },
          items: [
            { item: 'test/bow', quantity: 1, equipped: true, attuned: false },
            { item: 'test/arrow', quantity: 2, equipped: false, attuned: false },
          ],
        },
      }),
    );

    component.rollStep(bow, bow.steps[0]);
    expect(component.sheet()?.character.items[1].quantity).toBe(1);

    component.rollAll(bow, bow.steps[0]);
    expect(component.sheet()?.character.items[1].quantity).toBe(0);
  });

  it('removes the effect when concentration ends by choice', () => {
    open();
    component.sheet.set(
      sheetWith({
        concentration: concentrating('Ember Veil'),
        activeEffects: [emberVeil('Ember Veil')],
      }),
    );

    component.endConcentration();

    expect(component.sheet()?.concentration).toBeNull();
    expect(component.sheet()?.activeEffects).toEqual([]);
  });

  it('offers the slot levels a leveled spell can use and none for a cantrip', () => {
    open();
    const leveled = action({
      ref: 'spell:test/fireball:test/mage',
      name: 'Fireball',
      source: 'spell',
      group: 'magic',
      slotLevel: 1,
      slotPool: 'spellcasting',
    });
    const cantrip = action({
      ref: 'spell:test/spark:test/mage',
      name: 'Spark',
      source: 'spell',
      group: 'magic',
      slotLevel: 0,
      slotPool: null,
    });
    component.sheet.set(
      sheetWith({
        spellSlotMax: [
          { pool: 'spellcasting', level: 1, max: 3 },
          { pool: 'spellcasting', level: 2, max: 1 },
          { pool: 'spellcasting', level: 3, max: 0 },
        ],
      }),
    );

    expect(component.slotLevels(leveled)).toEqual([1, 2]);
    expect(component.slotLevels(cantrip)).toEqual([]);
    component.setCastLevel(leveled, '2');
    expect(component.castLevel(leveled)).toBe(2);
  });

  it('casts at the chosen slot level with its row and slot spend in the log', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const fireball = action({
      ref: 'spell:test/fireball:test/mage',
      name: 'Fireball',
      source: 'spell',
      group: 'magic',
      slotLevel: 1,
      slotPool: 'spellcasting',
      costs: [
        {
          kind: 'spell_slot',
          label: 'Level 1 slot',
          resource: null,
          level: 1,
          amount: 1,
          pool: 'spellcasting',
        },
      ],
      steps: [
        step({
          kind: 'damage',
          dice: '1d6',
          damage: [{ dice: '1d6', type: 'fire' }],
        }),
      ],
      scaling: [
        { level: 2, damage: [{ dice: '2d6', type: 'fire' }], heal: null, note: null },
      ],
    });
    component.sheet.set(sheetWith({ actions: [fireball] }));

    component.rollStep(fireball, fireball.steps[0], 2);

    const sheet = component.sheet();
    const cast = sheet?.rollLog.find((entry) => entry.kind === 'damage');
    expect(cast?.label).toBe('Fireball (slot level 2) damage');
    expect(cast?.formula).toBe('2d6');
    expect(cast?.total).toBe(2);
    expect(sheet?.spellSlots).toEqual([
      {
        pool: 'spellcasting',
        slotLevel: 2,
        spent: 1,
        shortRestGeneration: 0,
        longRestGeneration: 0,
      },
    ]);
  });

  it('splits the abilities into a physical and a mental band, three across', () => {
    open();
    component.sheet.set(sheetWith());

    const sections = component.abilitySections();
    expect(sections.map((section) => section.label)).toEqual(['Physical', 'Mental']);
    expect(sections.map((section) => section.rows.map((row) => row.ability))).toEqual([
      ['STR', 'DEX', 'CON'],
      ['INT', 'WIS', 'CHA'],
    ]);

    show('overview');
    const grids = (fixture.nativeElement as HTMLElement).querySelectorAll('.ability-grid');
    expect(grids).toHaveLength(2);
    expect(grids[0].querySelectorAll('.ability')).toHaveLength(3);
  });

  it('puts a healing item first, then magic and the dearest, and hides Attune where it cannot apply', () => {
    open();
    const carried = (
      ref: string,
    ): { item: string; quantity: number; equipped: boolean; attuned: boolean } => ({
      item: ref,
      quantity: 1,
      equipped: false,
      attuned: false,
    });
    component.sheet.set(
      sheetWith({
        character: {
          ...emptyCharacter('test-uuid', 'Seer'),
          hp: { max: 10, current: 10, temp: 0 },
          items: [
            carried('test/rope'),
            carried('test/potion'),
            carried('test/ring'),
            carried('test/sword'),
          ],
        },
        items: [
          {
            ref: 'test/rope',
            name: 'Rope',
            weight: 5,
            costCp: 100,
            requiresAttunement: false,
            isMagicalItem: false,
            hasEffects: false,
            armour: null,
            weapon: null,
          },
          {
            ref: 'test/potion',
            name: 'Potion of Healing',
            weight: 0.5,
            costCp: 500,
            requiresAttunement: false,
            isMagicalItem: false,
            hasEffects: false,
            armour: null,
            weapon: null,
          },
          {
            ref: 'test/ring',
            name: 'Ring of Warmth',
            weight: 0,
            costCp: 1000,
            requiresAttunement: true,
            isMagicalItem: true,
            hasEffects: true,
            armour: null,
            weapon: null,
          },
          {
            ref: 'test/sword',
            name: 'Longsword',
            weight: 3,
            costCp: 1500,
            requiresAttunement: false,
            isMagicalItem: false,
            hasEffects: false,
            armour: null,
            weapon: null,
          },
        ],
        actions: [
          action({
            ref: 'item:test/potion',
            name: 'Potion of Healing',
            group: 'item',
            ownerKind: 'item',
            owner: 'test/potion',
            steps: [step({ kind: 'heal', dice: '2d4' })],
          }),
        ],
      }),
    );

    expect(component.inventoryRows().map((row) => row.name)).toEqual([
      'Potion of Healing',
      'Ring of Warmth',
      'Longsword',
      'Rope',
    ]);

    show('inventory');
    const element = fixture.nativeElement as HTMLElement;
    const rows = Array.from(element.querySelectorAll('.inventory'));
    const attune = (index: number): boolean =>
      Array.from(rows[index].querySelectorAll('button')).some(
        (button) => (button.textContent ?? '').trim() === 'Attune',
      );
    expect(attune(0)).toBe(false);
    expect(attune(1)).toBe(true);
    expect(attune(2)).toBe(false);
  });

  it('switches the hit-point card to death saves at 0 and records the roll', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    component.sheet.set(
      sheetWith({
        character: {
          ...emptyCharacter('test-uuid', 'Seer'),
          hp: { max: 10, current: 0, temp: 0 },
        },
      }),
    );
    show('overview');
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('.death-saves')).not.toBeNull();

    component.rollDeathSave();
    expect(component.sheet()?.combat.deathSaveFailures).toBe(2);
    expect(component.deathState()).toBe('Rolling');

    component.adjustDeathSave('failure', 1);
    expect(component.sheet()?.combat.deathSaveFailures).toBe(3);
    expect(component.deathState()).toBe('Dead');

    component.damageAmount.set(5);
    component.heal();
    expect(component.sheet()?.character.hp.current).toBe(5);
    expect(component.sheet()?.combat.deathSaveFailures).toBe(0);
  });

  it('adds a death save failure when damage lands at 0 hit points', () => {
    open();
    component.sheet.set(
      sheetWith({
        character: {
          ...emptyCharacter('test-uuid', 'Seer'),
          hp: { max: 10, current: 0, temp: 0 },
        },
      }),
    );
    component.damageAmount.set(3);

    component.takeDamage();

    expect(component.sheet()?.combat.deathSaveFailures).toBe(1);
    expect(
      component.sheet()?.rollLog.some((entry) => entry.label.includes('Death save failure')),
    ).toBe(true);
  });

  it('keeps a log-only action as a mention and gives an attack its own row', () => {
    open();
    const dash = action({
      ref: 'core/dash',
      key: 'dash',
      name: 'Dash',
      group: 'standard',
      ownerKind: 'character',
      owner: 'core',
      steps: [step({ kind: 'note', label: 'Gain extra movement.' })],
    });
    const attack = action({
      ref: 'weapon:test/sword',
      name: 'Longsword',
      group: 'attack',
      ownerKind: 'item',
      owner: 'test/sword',
      steps: [step({ damage: [{ dice: '1d8', type: 'slashing' }] })],
    });
    component.sheet.set(sheetWith({ actions: [dash, attack] }));

    show('actions');
    const groups = component.actionGroups();
    const standard = groups.find((group) => group.group === 'standard');
    expect(standard?.rows).toEqual([]);
    expect(standard?.mentions.map((entry) => entry.name)).toEqual(['Dash']);

    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('.mention')?.textContent).toContain('Dash');
    expect(element.querySelector('.action-list .action-head h3')?.textContent).toContain(
      'Longsword',
    );
  });

  it('casts a spell from its own row on the Spells tab', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const bolt = action({
      ref: 'spell:test/ember-bolt:test/mage',
      name: 'Ember Bolt',
      source: 'spell',
      group: 'magic',
      ownerKind: 'spell',
      owner: 'test/ember-bolt',
      slotLevel: 0,
      slotPool: null,
      steps: [step({ label: 'Spell attack', damage: [{ dice: '1d10', type: 'fire' }] })],
    });
    component.sheet.set(
      sheetWith({
        actions: [bolt],
        spells: [
          spell({ ref: 'test/ember-bolt', name: 'Ember Bolt', level: 0, classRef: 'test/mage' }),
        ],
      }),
    );
    show('spells');

    const element = fixture.nativeElement as HTMLElement;
    element.querySelector<HTMLButtonElement>('.spell-head')?.click();
    fixture.detectChanges();
    const cast = element.querySelector<HTMLButtonElement>('.spell-cast button');
    expect(cast?.textContent).toContain('Spell attack');

    cast?.click();
    fixture.detectChanges();
    expect(component.sheet()?.rollLog.some((entry) => entry.label === 'Ember Bolt attack')).toBe(
      true,
    );
  });

  it('shows the dice the roll produced in the banner', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const bolt = action({
      steps: [step({ damage: [{ dice: '1d8', type: 'force' }] })],
    });
    component.sheet.set(sheetWith({ actions: [bolt] }));

    component.rollStep(bolt, bolt.steps[0]);

    expect(component.rollDisplay()?.label).toBe('Fate Bolt attack');
    expect(component.rollDisplay()?.dice).toEqual([{ sides: 20, value: 1 }]);
    expect(component.rollDisplay()?.total).toBe(
      component.sheet()?.rollLog[0].total,
    );
    expect(component.shownDice()).toEqual([{ sides: 20, value: 1 }]);
  });

  it('keeps the spellcasting summary above the spell list', () => {
    open();
    component.sheet.set(
      sheetWith({
        classes: [
          {
            ref: 'test/mage',
            name: 'Mage',
            level: 1,
            spellcastingAbility: 'INT',
            castingProgression: 'full',
          },
        ],
        spells: [spell({ classRef: 'test/mage' })],
      }),
    );
    show('spells');

    const titles = cards();
    expect(titles.indexOf('Spellcasting')).toBeGreaterThanOrEqual(0);
    expect(titles.indexOf('Spellcasting')).toBeLessThan(titles.indexOf('Spells'));
  });
});
