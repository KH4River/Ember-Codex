import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { emptyCharacter } from '@/characters/emptyCharacter';
import type { ActionDetail, ActionStep, ActiveEffect, ConcentrationState, SheetData } from '@/models/Sheet';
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
  proficient: true,
  bonus: 0,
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
  activation: 'action',
  note: null,
  ownerKind: 'feature',
  owner: 'test/oracle',
  costs: [],
  steps: [],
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
});
