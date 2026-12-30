import { MatSnackBar } from '@angular/material/snack-bar';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { emptyCharacter } from '@/characters/emptyCharacter';
import { EN } from '@/i18n/en';
import { renderDisplay, text } from '@/i18n/messages';
import {
  action,
  concentrating,
  damagingConcentration,
  feature,
  sheetEffect,
  sheetWith,
  spell,
  step,
} from '@/testing/sheet-fixture';
import { featureText } from '@/characters/sheetInfo';
import type { CharacterRollLogEntry } from '@/models/Character';
import type {
  ActionStep,
  ActiveEffect,
  SheetCombatSave,
  SheetData,
  SheetEffect,
  SkillSummary,
} from '@/models/Sheet';
import { CharactersService } from '@/characters/characters.service';
import type { RollPreferences } from '@/models/Advantage';
import { LocaleService } from '@/locale/locale.service';

import { CharacterSheetPage } from './character-sheet-page';

let advantageDefaults: RollPreferences = {};

const characters = {
  loadSheet: vi.fn(async (): Promise<SheetData | null> => null),
  saveCombatState: vi.fn(async (_uuid: string, _state: SheetCombatSave) => undefined),
  getSettings: vi.fn(async () => ({ rollPreferences: advantageDefaults })),
};

const advantageOnChecks = (): SheetEffect =>
  sheetEffect({
    rollModifiers: [
      {
        id: 90,
        scope: 'ability_check',
        ability: null,
        kind: 'advantage',
        amount: 0,
        dice: null,
        damageType: null,
        trigger: null,
        basis: null,
        multiplier: { numerator: 1, denominator: 1 },
        when: null,
        limit: 'none',
      },
    ],
  });

/** Jack of All Trades as the pack stores it: half proficiency on a skill check
 *  that lacks proficiency. */
const jackOfAllTrades = (): SheetEffect =>
  sheetEffect({
    rollModifiers: [
      {
        scope: 'skill_check',
        ability: null,
        kind: 'proficiency',
        amount: 0,
        dice: null,
        damageType: null,
        trigger: null,
        id: 0,
        limit: 'none',
        basis: null,
        multiplier: { numerator: 1, denominator: 2 },
        when: { kind: 'not_proficient' },
      },
    ],
  });

const emberVeil = (name: string): ActiveEffect => ({
  id: 1,
  spell: null,
  feature: null,
  item: null,
  effect: null,
  name,
  durationKind: 'minutes',
  durationAmount: 1,
  remaining: 10,
  expiresOn: 'turn_end',
  concentration: true,
  note: null,
  startedRound: 0,
});

const latestLog = (
  log: readonly CharacterRollLogEntry[],
): CharacterRollLogEntry | undefined => log[log.length - 1];

const rollLogRow = (
  overrides: Partial<CharacterRollLogEntry> = {},
): CharacterRollLogEntry => ({
  id: 0,
  createdAt: new Date().toISOString(),
  label: 'Attack',
  messageKey: null,
  values: null,
  kind: 'attack',
  formula: null,
  total: null,
  detail: null,
  detailKey: null,
  seed: null,
  sourceName: null,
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
    advantageDefaults = {};
    characters.loadSheet.mockResolvedValue(null);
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

  const seed = async (sheet: SheetData): Promise<void> => {
    characters.loadSheet.mockResolvedValue(sheet);
    await component.store().load();
  };

  const cards = (): string[] =>
    Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('.card-title'),
    ).map((title) => (title.textContent ?? '').trim());

  const show = (
    view: 'actions' | 'spells' | 'inventory' | 'features',
  ): void => {
    component.activeView.set(view);
    fixture.detectChanges();
  };

  it('keeps the advantage choices behind character settings, not in a tab', async () => {
    open();
    await seed(sheetWith());
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    const tabs = Array.from(page.querySelectorAll('.view-tab')).map((tab) => tab.textContent?.trim());

    expect(tabs).not.toContain('Overview');
    expect(component.activeView()).toBe('actions');
    expect(cards().join()).not.toContain('Advantage');

    page.querySelector<HTMLElement>('.character-settings')!.click();
    fixture.detectChanges();
    expect(cards().join()).toContain('Advantage');

    page.querySelector<HTMLElement>('.settings-close')!.click();
    fixture.detectChanges();
    expect(cards().join()).not.toContain('Advantage');
  });

  it('shows one view at a time beside cards that stay put', async () => {
    open();
    await seed(sheetWith());
    fixture.detectChanges();
    const always = ['Saving throws', 'Skills', 'Passives', 'Roll log', 'Conditions'];

    show('actions');
    expect(cards()).toEqual(expect.arrayContaining([...always, 'Actions']));
    expect(cards()).not.toContain('Advantage');

    // This character has no spellcasting class, so the view falls back to the
    // actions instead of opening an empty Spells tab.
    show('spells');
    expect(cards()).toContain('Actions');
    expect(cards()).not.toContain('Spells');

    show('inventory');
    expect(cards()).toContain('Inventory');

    show('features');
    expect(cards()).toEqual(
      expect.arrayContaining(['Features', 'Proficiencies', 'Identity', 'Experience']),
    );
    expect(cards()).not.toContain('Inventory');
  });

  it('drives the views and rows from the keyboard', async () => {
    open();
    const steps = [step()];
    await seed(
      sheetWith({ actions: [action({ steps }), action({ ref: 'test/second', key: 'second', steps })] }),
    );
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    document.body.appendChild(element);
    const press = (key: string): void => {
      (document.activeElement ?? document.body).dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true }),
      );
      fixture.detectChanges();
    };

    press('2');
    press('1');
    expect(component.activeView()).toBe('actions');

    const rows = element.querySelectorAll('.pane-mid .action-row');
    press('ArrowDown');
    expect(rows[0].contains(document.activeElement)).toBe(true);
    press('ArrowDown');
    expect(rows[1].contains(document.activeElement)).toBe(true);

    component.conditionInfo.set({ name: 'Prone', body: 'Lying down.', sections: [] });
    press('Escape');
    expect(component.conditionInfo()).toBeNull();
    element.remove();
  });

  it('keeps the six scores and their modifiers in the header', async () => {
    open();
    await seed(sheetWith());
    fixture.detectChanges();
    const header = (fixture.nativeElement as HTMLElement).querySelector('.sheet-header')!;
    const roll = vi.spyOn(component, 'rollAbilityCheck');

    const scores = header.querySelectorAll<HTMLButtonElement>('.ability');
    expect(scores).toHaveLength(6);
    scores[0].click();

    expect(roll).toHaveBeenCalledWith('STR');
    expect(Array.from(scores, (score) => score.querySelector('.vital-label')!.textContent)).toEqual([
      'STR',
      'DEX',
      'CON',
      'INT',
      'WIS',
      'CHA',
    ]);
  });

  it('reads full text in the pane when the window is wide', async () => {
    open();
    await seed(sheetWith());
    component.wide.set(true);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('.reader')!.textContent).toContain('Select a name');

    component.conditionInfo.set({ name: 'Prone', body: 'Lying down.', sections: [] });
    fixture.detectChanges();

    expect(element.querySelector('.reader')!.textContent).toContain('Lying down.');
    expect(element.querySelector('.info-layer')).toBeNull();
  });

  it('leaves the manual overrides to the edit page, not the sheet', async () => {
    open();
    await seed(sheetWith());
    show('features');

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).not.toContain('Manual overrides');
    expect(text).not.toContain('Sheet settings');
  });

  it('opens the view named in the query parameter', async () => {
    const router = TestBed.inject(Router);
    await router.navigate([], { queryParams: { view: 'actions' } });

    open();
    await seed(sheetWith());
    fixture.detectChanges();

    expect(component.activeView()).toBe('actions');
    expect(cards()).toContain('Actions');
  });

  it('offers the Spells tab only to a character who can cast', async () => {
    open();
    await seed(sheetWith());
    fixture.detectChanges();
    const tabs = (): string[] =>
      Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll('.view-tab'),
      ).map((tab) => (tab.textContent ?? '').trim());

    expect(tabs()).not.toContain('Spells');

    await seed(
      sheetWith({
        classes: [
          {
            ref: 'test/mage',
            name: 'Mage',
            level: 1,
            hitDie: 6,
            spellcastingAbility: 'INT',
            castingProgression: 'full',
          },
        ],
      }),
    );
    fixture.detectChanges();

    expect(tabs()).toContain('Spells');
  });

  it('marks a character bloodied from half its hit points down', async () => {
    open();
    const at = async (current: number): Promise<string | null> => {
      await seed(
        sheetWith({
          character: {
            ...emptyCharacter('test-uuid', 'Seer'),
            hp: { max: 10, current, temp: 0 },
          },
        }),
      );
      return component.hpStatus();
    };

    expect(await at(10)).toBeNull();
    expect(await at(6)).toBeNull();
    // Half counts: 5 of 10 is bloodied.
    expect(await at(5)).toBe('bloodied');
    expect(await at(2)).toBe('bloodied');
    expect(await at(0)).toBeNull();
  });

  it('hides roll-log entries older than five hours', async () => {
    open();
    const now = Date.now();
    await seed(
      sheetWith({
        rollLog: [
          rollLogRow({
            createdAt: new Date(now - 6 * 60 * 60 * 1000).toISOString(),
            label: 'Old attack',
          }),
          rollLogRow({ createdAt: new Date(now).toISOString(), label: 'Fresh attack' }),
        ],
      }),
    );

    expect(component.recentLog().map((entry) => entry.label)).toEqual(['Fresh attack']);
  });

  it('clears the log from its button and saves the empty state', async () => {
    open();
    await seed(sheetWith({ rollLog: [rollLogRow()] }));
    fixture.detectChanges();
    const clear = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      '.log-clear',
    );
    expect(clear).toBeTruthy();

    clear?.click();
    fixture.detectChanges();
    vi.advanceTimersByTime(400);

    expect(component.sheet()?.rollLog).toEqual([]);
    expect(characters.saveCombatState).toHaveBeenCalled();
  });

  it('keeps the sheet state and the save timer when the view changes', async () => {
    open();
    await seed(sheetWith());
    fixture.detectChanges();
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    document.documentElement.scrollTop = 500;

    component.selectView('inventory');
    fixture.detectChanges();
    expect(component.activeView()).toBe('inventory');
    expect(document.documentElement.scrollTop).toBe(0);

    component.damageAmount.set(3);
    component.takeDamage();
    vi.advanceTimersByTime(400);

    expect(component.sheet()?.character.hp.current).toBe(7);
    expect(characters.saveCombatState).toHaveBeenCalledTimes(1);
  });

  it('ends a turn and can reset the count', async () => {
    open();
    await seed(sheetWith());

    component.endTurn();
    expect(component.sheet()?.combat.turn).toBe(1);

    component.resetTurns();
    expect(component.sheet()?.combat.turn).toBe(0);
  });

  it('takes damage from the sticky tile, spending temporary hit points first', async () => {
    open();
    await seed(sheetWith());
    fixture.detectChanges();
    const tile = (fixture.nativeElement as HTMLElement).querySelector('.stat-hp');
    expect(tile).toBeTruthy();

    const temp = (): HTMLInputElement => tile!.querySelector<HTMLInputElement>('.hp-temp')!;
    const amount = (): HTMLInputElement => tile!.querySelector<HTMLInputElement>('.hp-amount')!;
    temp().value = '4';
    temp().dispatchEvent(new Event('change'));
    fixture.detectChanges();
    amount().value = '6';
    amount().dispatchEvent(new Event('input'));
    fixture.detectChanges();
    tile!.querySelector<HTMLButtonElement>('.hp-button.damage')!.click();
    fixture.detectChanges();

    expect(component.sheet()?.character.hp.temp).toBe(0);
    expect(component.sheet()?.character.hp.current).toBe(8);
  });

  it('rolls the attack and the damage as two separate rolls', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const bolt = action({
      steps: [step({ damage: [{ dice: '1d8', type: 'force' }] })],
    });
    await seed(sheetWith({ actions: [bolt] }));

    component.rollStep(bolt, bolt.steps[0]);
    const afterAttack = component.sheet()?.rollLog ?? [];
    expect(afterAttack.map((entry) => entry.label)).toEqual(['Fate Bolt attack']);
    expect(component.tumble.display()?.label).toBe('Fate Bolt attack');

    component.clearRoll();
    component.rollDamage(bolt, bolt.steps[0]);
    const log = component.sheet()?.rollLog ?? [];
    expect(log.map((entry) => entry.label)).toEqual([
      'Fate Bolt attack',
      'Fate Bolt damage',
    ]);
    expect(log[1].formula).toBe('1d8');
    expect(log[1].total).toBe(1);
    expect(log.map((entry) => entry.messageKey)).toEqual([
      'sheet.log.attack',
      'sheet.log.actionDamage',
    ]);
    expect(component.tumble.display()?.label).toBe('Fate Bolt damage');
  });

  it('writes an action and its mode for a save, not a sentence', async () => {
    open();
    const veil = action({ steps: [step({ kind: 'save', ability: 'DEX', dc: 13 })] });
    await seed(sheetWith({ actions: [veil] }));

    component.rollStep(veil, veil.steps[0]);

    expect(component.sheet()?.rollLog[0]).toMatchObject({
      messageKey: 'sheet.log.save',
      values: { action: 'Fate Bolt' },
      kind: 'save',
    });
  });

  it('waits for the player before replacing a concentration', async () => {
    open();
    const veil = action({
      name: text('Sun Veil'),
      steps: [step({ kind: 'apply_effect', label: text('Sun Veil'), concentration: true })],
    });
    await seed(
      sheetWith({
        actions: [veil],
        concentration: concentrating('Ember Veil'),
        activeEffects: [emberVeil('Ember Veil')],
      }),
    );

    component.rollStep(veil, veil.steps[0]);
    expect(component.pendingReplace()?.name).toBe('Sun Veil');
    expect(component.sheet()?.concentration?.name).toBe('Ember Veil');
    expect(component.sheet()?.activeEffects).toHaveLength(1);

    component.confirmReplace();
    expect(component.sheet()?.concentration?.name).toBe('Sun Veil');
    expect(component.sheet()?.activeEffects.map((effect) => effect.name)).toEqual([
      'Sun Veil',
    ]);
    expect(component.pendingReplace()).toBeNull();
  });

  it('rolls damage dealt on its own without spending a slot', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const { spell: wall, cast } = damagingConcentration();
    const separateDamage = step({
      kind: 'damage',
      ability: null,
      damage: [{ dice: '5d6', type: 'cold' }],
    });
    await seed(
      sheetWith({
        spells: [wall],
        actions: [{ ...cast, separateDamage }],
        spellSlotMax: [{ pool: 'spellcasting', level: 1, max: 2 }],
      }),
    );

    expect(component.spellRow(wall, 1).separate?.text).toBe('5d6');
    const extras = component.spellExtras(component.spellRow(wall, 1));
    component.flow().spellExtra(extras[extras.length - 1]);

    expect(component.tumble.display()?.total).toBe(5);
    expect(component.sheet()?.spellSlots).toEqual([]);
    expect(component.sheet()?.activeEffects).toEqual([]);
  });

  it('names the save of damage dealt on its own', async () => {
    open();
    const { spell: wall, cast } = damagingConcentration();
    const separateDamage = step({
      kind: 'damage',
      ability: 'CON',
      damage: [{ dice: '5d6', type: 'cold' }],
    });
    await seed(sheetWith({ spells: [wall], actions: [{ ...cast, separateDamage }] }));

    expect(component.spellRow(wall, 1).separate?.text).toMatch(/^5d6 · .*CON$/);
  });

  it('rolls a spell’s healing from its row without spending a slot', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const { spell: cure, cast } = damagingConcentration();
    const steps = [step({ kind: 'heal', dice: '2d8', damage: [], damageBonus: 3 })];
    await seed(
      sheetWith({
        spells: [cure],
        actions: [{ ...cast, steps }],
        spellSlotMax: [{ pool: 'spellcasting', level: 1, max: 2 }],
      }),
    );

    expect(component.spellRow(cure, 1).heal?.text).toBe('2d8+3');
    component.flow().spellExtra(component.spellExtras(component.spellRow(cure, 1))[0]);

    expect(component.tumble.display()?.total).toBe(5);
    expect(component.sheet()?.spellSlots).toEqual([]);
  });

  it('calls temporary hit points what they are', async () => {
    open();
    const { spell: ward, cast } = damagingConcentration();
    const steps = [step({ kind: 'heal', dice: '2d4 + 4', damage: [], temporary: true })];
    await seed(sheetWith({ spells: [ward], actions: [{ ...cast, steps }] }));

    expect(component.spellRow(ward, 1).heal?.text).toBe('Temp HP: 2d4 + 4');
  });

  it('says how much a draining spell heals, rounded down', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const { cast } = damagingConcentration();
    const drain = {
      ...cast,
      healsHalf: true,
      steps: [step({ kind: 'damage', damage: [{ dice: '3d6', type: 'necrotic' }], dice: '3d6' })],
    };
    await seed(sheetWith({ actions: [drain] }));

    component.rollDamage(drain, drain.steps[0]);

    expect(component.tumble.display()?.total).toBe(3);
    expect(component.tumble.display()?.extra.map((line) => line.total)).toEqual([1]);
  });

  it('adds the step bonus to a healing roll', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const cure = action({
      steps: [step({ kind: 'heal', dice: '2d8', damage: [], damageBonus: 3 })],
    });
    await seed(sheetWith({ actions: [cure] }));

    component.rollStep(cure, cure.steps[0]);

    expect(component.tumble.display()?.total).toBe(5);
  });

  it('starts a damaging concentration spell in the same press as its cast', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const { spell: moon, cast } = damagingConcentration();
    await seed(
      sheetWith({
        spells: [moon],
        actions: [cast],
        spellSlotMax: [{ pool: 'spellcasting', level: 1, max: 2 }],
      }),
    );

    component.castSpell(moon, 1);

    expect(component.sheet()?.concentration).toMatchObject({
      name: 'Moonbeam',
      remaining: 10,
    });
    expect(component.sheet()?.activeEffects.map((effect) => effect.name)).toEqual([
      'Moonbeam',
    ]);
    expect(
      component.sheet()?.spellSlots.find((slot) => slot.slotLevel === 1)?.spent,
    ).toBe(1);
    expect(component.sheet()?.rollLog.map((entry) => entry.label)).toEqual([
      'Moonbeam damage',
      'Applied: Moonbeam',
    ]);
  });

  it('holds a damaging cast for the replacement answer, then applies both', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const { spell: moon, cast } = damagingConcentration();
    await seed(
      sheetWith({
        spells: [moon],
        actions: [cast],
        concentration: concentrating('Ember Veil'),
        activeEffects: [emberVeil('Ember Veil')],
        spellSlotMax: [{ pool: 'spellcasting', level: 1, max: 2 }],
      }),
    );

    component.castSpell(moon, 1);

    expect(component.pendingReplace()).not.toBeNull();
    expect(component.sheet()?.concentration?.name).toBe('Ember Veil');
    expect(component.sheet()?.activeEffects.map((effect) => effect.name)).toEqual([
      'Ember Veil',
    ]);
    expect(component.sheet()?.spellSlots).toEqual([]);
    expect(component.sheet()?.rollLog).toEqual([]);

    component.confirmReplace();

    expect(component.sheet()?.concentration?.name).toBe('Moonbeam');
    expect(component.sheet()?.activeEffects.map((effect) => effect.name)).toEqual([
      'Moonbeam',
    ]);
    expect(
      component.sheet()?.spellSlots.find((slot) => slot.slotLevel === 1)?.spent,
    ).toBe(1);
  });

  it('gives an effect the content row that started it, and a core action nothing', async () => {
    open();
    const duration = {
      kind: 'minutes',
      amount: 1,
      expiresOn: 'turn_end',
      concentration: false,
    } as const;
    const spellVeil = action({
      ref: 'spell:test/ember-veil:test/mage',
      name: text('Ember Veil'),
      source: 'spell',
      ownerKind: 'spell',
      owner: 'test/ember-veil',
      steps: [step({ kind: 'apply_effect', label: text('Ember Veil'), duration })],
    });
    const coreVeil = action({
      ref: 'core/veil',
      name: text('Rally'),
      ownerKind: 'character',
      owner: 'core',
      steps: [step({ kind: 'apply_effect', label: text('Rally'), duration })],
    });
    await seed(sheetWith({ actions: [spellVeil, coreVeil] }));

    component.rollStep(spellVeil, spellVeil.steps[0]);
    component.rollStep(coreVeil, coreVeil.steps[0]);

    expect(
      component.sheet()?.activeEffects.map((effect) => ({
        spell: effect.spell,
        feature: effect.feature,
        item: effect.item,
      })),
    ).toEqual([
      { spell: 'test/ember-veil', feature: null, item: null },
      { spell: null, feature: null, item: null },
    ]);
  });

  it('adds the condition an effect step names, with its countdown', async () => {
    open();
    const veil = action({
      name: text('Dread Veil'),
      steps: [
        step({
          kind: 'apply_effect',
          label: text('Dread Veil'),
          condition: 'test/frightened',
          duration: { kind: 'rounds', amount: 3, expiresOn: 'turn_end', concentration: false },
        }),
      ],
    });
    await seed(sheetWith({ actions: [veil] }));

    component.rollStep(veil, veil.steps[0]);

    expect(component.sheet()?.conditions).toEqual([
      { condition: 'test/frightened', remainingRounds: 3, severity: 1 },
    ]);
  });

  it('runs a short-rest feature that regains a term amount, once per long rest', async () => {
    open();
    const restoration = action({
      ref: 'test/sorcerous-restoration',
      name: text('Sorcerous Restoration'),
      trigger: 'short_rest',
      oncePer: 'long_rest',
      steps: [
        step({
          kind: 'regain',
          resource: 'test/sorcery-points',
          amountKind: 'half_level',
          amountClass: 'test/sorcerer',
        }),
      ],
    });
    await seed(
      sheetWith({
        character: {
          ...emptyCharacter('test-uuid', 'Seer'),
          classes: [{ class: 'test/sorcerer', level: 5, subclass: null }],
        },
        actions: [restoration],
        resources: [
          {
            ref: 'test/sorcery-points',
            name: 'Sorcery Points',
            classRef: 'test/sorcerer',
            featureRef: null,
            terms: [],
            maxByLevel: [],
            minimum: 0,
            recovery: [],
            level: 5,
            spent: 4,
            maxOverride: 5,
            shortRestGeneration: 0,
            longRestGeneration: 0,
          },
        ],
      }),
    );

    component.runRestAction(restoration);

    expect(component.sheet()?.resources[0].spent).toBe(2);
    expect(component.restActionUsed(restoration)).toBe(true);
  });

  it('opens a logged action with the text of the feature that grants it', async () => {
    open();
    const arcane = action({
      ref: 'test/arcane-recovery',
      name: text('Arcane Recovery'),
      ownerKind: 'feature',
      owner: 'test/arcane-feature',
    });
    await seed(
      sheetWith({
        actions: [arcane],
        features: [
          { ref: 'test/arcane-feature', name: 'Arcane Recovery', description: 'Recover.' } as never,
        ],
      }),
    );

    component.showActionInfo(arcane);

    expect(component.conditionInfo()?.body).toBe('Recover.');
  });

  it('restores the highest slots within a short-rest budget', async () => {
    open();
    const arcane = action({
      ref: 'test/arcane-recovery',
      name: text('Arcane Recovery'),
      trigger: 'short_rest',
      oncePer: 'long_rest',
      slotRestore: {
        pool: 'spellcasting',
        budgetKind: 'half_level',
        classRef: 'test/wizard',
        rounding: 'up',
        maxSlotLevel: 5,
      },
    });
    await seed(
      sheetWith({
        character: {
          ...emptyCharacter('test-uuid', 'Seer'),
          classes: [{ class: 'test/wizard', level: 5, subclass: null }],
        },
        actions: [arcane],
        spellSlotMax: [
          { pool: 'spellcasting', level: 1, max: 2 },
          { pool: 'spellcasting', level: 2, max: 1 },
        ],
        spellSlots: [
          {
            pool: 'spellcasting',
            slotLevel: 1,
            spent: 2,
            shortRestGeneration: 0,
            longRestGeneration: 0,
          },
          {
            pool: 'spellcasting',
            slotLevel: 2,
            spent: 1,
            shortRestGeneration: 0,
            longRestGeneration: 0,
          },
        ],
      }),
    );

    component.runRestAction(arcane);

    // Wizard 5 gives a budget of 3: one level 2 and one level 1.
    expect(component.sheet()?.spellSlots.map((slot) => slot.spent)).toEqual([1, 0]);
  });

  it('adds a weapon damage rider to the damage roll', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const blade = action({
      ref: 'weapon:test/blade',
      name: text('Blade'),
      source: 'weapon',
      group: 'attack',
      ownerKind: 'item',
      owner: 'test/blade',
      steps: [
        step({
          kind: 'attack',
          ability: 'STR',
          proficiency: 'weapon',
          damage: [{ dice: '1d8', type: 'slashing' }],
          damageBonus: 0,
        }),
      ],
    });
    await seed(
      sheetWith({
        actions: [blade],
        effects: [
          sheetEffect({
            rollModifiers: [
              {
                id: 0,
                scope: 'weapon_damage',
                ability: 'STR',
                kind: 'flat',
                amount: 2,
                dice: null,
                damageType: null,
                trigger: null,
                basis: null,
                multiplier: { numerator: 1, denominator: 1 },
                when: null,
                limit: 'none',
              },
            ],
          }),
        ],
      }),
    );

    component.rollDamage(blade, blade.steps[0]);

    // The lowest d8 face plus the rider.
    expect(latestLog(component.sheet()?.rollLog ?? [])?.total).toBe(3);
  });

  it('spends a turn-limited rider once, and again after End turn', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const blade = action({
      ref: 'weapon:test/blade',
      name: text('Blade'),
      source: 'weapon',
      group: 'attack',
      ownerKind: 'item',
      owner: 'test/blade',
      steps: [
        step({
          kind: 'attack',
          ability: 'STR',
          proficiency: 'weapon',
          damage: [{ dice: '1d8', type: 'slashing' }],
          damageBonus: 0,
        }),
      ],
    });
    await seed(
      sheetWith({
        actions: [blade],
        effects: [
          sheetEffect({
            rollModifiers: [
              {
                id: 991,
                scope: 'weapon_damage',
                ability: 'STR',
                kind: 'flat',
                amount: 2,
                dice: null,
                damageType: null,
                trigger: null,
                basis: null,
                multiplier: { numerator: 1, denominator: 1 },
                when: null,
                limit: 'turn',
              },
            ],
          }),
        ],
      }),
    );

    component.rollDamage(blade, blade.steps[0]);
    expect(latestLog(component.sheet()?.rollLog ?? [])?.total).toBe(3);
    component.clearRoll();
    component.rollDamage(blade, blade.steps[0]);
    expect(latestLog(component.sheet()?.rollLog ?? [])?.total).toBe(1);
    component.endTurn();
    component.clearRoll();
    component.rollDamage(blade, blade.steps[0]);
    expect(latestLog(component.sheet()?.rollLog ?? [])?.total).toBe(3);
  });

  it('adds a class-level bonus to a heal step', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const wind = action({
      name: text('Second Wind'),
      steps: [
        step({
          kind: 'heal',
          dice: '1d10',
          valueBonus: { kind: 'class_level', class: 'test/fighter' },
        }),
      ],
    });
    await seed(
      sheetWith({
        character: {
          ...emptyCharacter('test-uuid', 'Seer'),
          classes: [{ class: 'test/fighter', level: 4, subclass: null }],
        },
        actions: [wind],
      }),
    );

    component.rollStep(wind, wind.steps[0]);

    // The lowest d10 face plus the Fighter level.
    expect(latestLog(component.sheet()?.rollLog ?? [])?.total).toBe(5);
  });

  it('keeps the concentration when the player cancels', async () => {
    open();
    const veil = action({
      name: text('Sun Veil'),
      steps: [step({ kind: 'apply_effect', label: text('Sun Veil'), concentration: true })],
    });
    await seed(
      sheetWith({ concentration: concentrating('Ember Veil') }),
    );

    component.rollStep(veil, veil.steps[0]);
    component.cancelReplace();
    expect(component.pendingReplace()).toBeNull();
    expect(component.sheet()?.concentration?.name).toBe('Ember Veil');
  });

  it('asks for the concentration save after damage and drops it on a failure', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    await seed(
      sheetWith({
        character: { ...emptyCharacter('test-uuid', 'Seer'), hp: { max: 40, current: 40, temp: 0 } },
        concentration: concentrating('Ember Veil'),
        activeEffects: [emberVeil('Ember Veil')],
      }),
    );
    component.damageAmount.set(30);

    component.takeDamage();
    expect(component.pendingConcentrationSave()?.dc).toBe(15);
    expect(component.sheet()?.concentration?.name).toBe('Ember Veil');

    component.rollConcentrationSave();

    const sheet = component.sheet();
    expect(component.pendingConcentrationSave()).toBeNull();
    expect(sheet?.concentration).toBeNull();
    expect(sheet?.activeEffects).toEqual([]);
    expect(sheet?.rollLog.some((entry) => entry.label.includes('Concentration broken'))).toBe(
      true,
    );
  });

  it('keeps the owed concentration save when the backdrop is clicked', async () => {
    open();
    await seed(
      sheetWith({
        character: { ...emptyCharacter('test-uuid', 'Seer'), hp: { max: 40, current: 40, temp: 0 } },
        concentration: concentrating('Ember Veil'),
      }),
    );
    component.damageAmount.set(30);
    component.takeDamage();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const prompt = host.querySelector('.prompt') as HTMLElement;
    (prompt.parentElement as HTMLElement).click();

    expect(component.pendingConcentrationSave()?.dc).toBe(15);
  });

  it('writes the unsaved change when the window closes', async () => {
    open();
    await seed(sheetWith({}));
    component.damageAmount.set(1);
    component.takeDamage();

    window.dispatchEvent(new Event('beforeunload'));
    await Promise.resolve();

    expect(characters.saveCombatState).toHaveBeenCalledTimes(1);
  });

  it('asks for no concentration save when the damage drops to 0 hit points', async () => {
    open();
    await seed(sheetWith({ concentration: concentrating('Ember Veil') }));
    component.damageAmount.set(30);

    component.takeDamage();

    expect(component.sheet()?.concentration).toBeNull();
    expect(component.pendingConcentrationSave()).toBeNull();
  });

  it('counts the concentration down with the turn and ends it at zero', async () => {
    open();
    await seed(
      sheetWith({ concentration: { ...concentrating('Ember Veil'), remaining: 2 } }),
    );

    component.endTurn();
    expect(component.sheet()?.concentration?.remaining).toBe(1);

    component.endTurn();
    expect(component.sheet()?.concentration).toBeNull();
  });

  it('groups spells by level and filters with the chips', async () => {
    open();
    await seed(
      sheetWith({
        spells: [
          spell({ name: 'Ember Bolt', level: 1 }),
          spell({ name: 'Light', level: 0 }),
          spell({ name: 'Glyph', level: 2 }),
        ],
      }),
    );

    expect(component.spellGroupsByLevel().map((group) => group.level)).toEqual([0, 1, 2]);

    component.setSpellFilter(1);
    expect(component.spellGroupsByLevel().map((group) => group.level)).toEqual([1]);
  });

  it('casts from the spell table and spends the slot', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const cast = action({
      ref: 'spell:test/ember-bolt:test/mage',
      name: text('Ember Bolt'),
      source: 'spell',
      group: 'magic',
      ownerKind: 'spell',
      owner: 'test/ember-bolt',
      slotLevel: 1,
      slotPool: 'spellcasting',
      costs: [
        {
          kind: 'spell_slot',
          label: text('Slot 1'),
          resource: null,
          level: 1,
          amount: 1,
          pool: 'spellcasting',
        },
      ],
      steps: [step({ damage: [{ dice: '1d10', type: 'fire' }] })],
    });
    await seed(
      sheetWith({
        spells: [
          spell({ ref: 'test/ember-bolt', name: 'Ember Bolt', level: 1, classRef: 'test/mage' }),
        ],
        actions: [cast],
        spellSlotMax: [{ pool: 'spellcasting', level: 1, max: 2 }],
      }),
    );
    show('spells');

    const element = fixture.nativeElement as HTMLElement;
    const row = element.querySelector('.action-row');
    expect(row?.textContent).toContain('Ember Bolt');
    const button = row?.querySelector<HTMLButtonElement>('.cast-chip');
    expect(button).toBeTruthy();

    button?.click();
    fixture.detectChanges();

    expect(
      component.sheet()?.spellSlots.find((slot) => slot.slotLevel === 1)?.spent,
    ).toBe(1);
  });

  it('casts a ritual spell without a slot, even with every slot spent', async () => {
    open();
    const cost = {
      kind: 'spell_slot' as const,
      label: text('Slot 1'),
      resource: null,
      level: 1,
      amount: 1,
      pool: 'spellcasting' as const,
    };
    await seed(
      sheetWith({
        spells: [
          spell({ ref: 'test/alarm', name: 'Alarm', level: 1, classRef: 'test/mage', ritual: true }),
        ],
        actions: [
          action({
            ref: 'spell:test/alarm:test/mage',
            name: text('Alarm'),
            source: 'spell',
            group: 'magic',
            ownerKind: 'spell',
            owner: 'test/alarm',
            slotLevel: 1,
            slotPool: 'spellcasting',
            costs: [cost],
            steps: [step({ kind: 'note', label: text('Ward') })],
          }),
        ],
        spellSlotMax: [{ pool: 'spellcasting', level: 1, max: 1 }],
        spellSlots: [
          {
            pool: 'spellcasting',
            slotLevel: 1,
            spent: 1,
            shortRestGeneration: 0,
            longRestGeneration: 0,
          },
        ],
      }),
    );
    show('spells');

    const element = fixture.nativeElement as HTMLElement;
    const button = element.querySelector<HTMLButtonElement>('.ritual-chip');
    expect(button?.disabled).toBe(false);

    button?.click();
    fixture.detectChanges();

    expect(component.sheet()?.spellSlots[0].spent).toBe(1);
    expect(component.sheet()?.rollLog).toHaveLength(1);
  });

  it('keeps the chosen damage type on the Actions damage button, and names it', async () => {
    open();
    const hit = step({ damage: [{ dice: '3d8', type: 'acid' }] });
    const orb = action({
      ref: 'spell:test/orb:test/mage',
      name: text('Orb'),
      source: 'spell',
      ownerKind: 'spell',
      owner: 'test/orb',
      slotLevel: 1,
      slotPool: 'spellcasting',
      steps: [hit],
    });
    const chosen = spell({
      ref: 'test/orb',
      name: 'Orb',
      classRef: 'test/mage',
      damageTypeChoices: ['acid', 'fire'],
    });
    await seed(
      sheetWith({
        classes: [
          {
            ref: 'test/mage',
            name: 'Mage',
            level: 1,
            hitDie: 6,
            spellcastingAbility: 'INT',
          } as never,
        ],
        spells: [chosen],
        actions: [orb],
        spellSlotMax: [{ pool: 'spellcasting', level: 1, max: 2 }],
      }),
    );
    show('spells');

    const options = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('.damage-type-select option'),
    ).map((option) => (option.textContent ?? '').trim());
    expect(options).toEqual(['Acid', 'Fire']);

    component.setDamageType(chosen, 'fire');
    component.rollDamage(orb, hit);

    const log = JSON.stringify(component.sheet()?.rollLog);
    expect([log.includes('Fire'), log.includes('Acid')]).toEqual([true, false]);
  });

  it('casts with a Metamagic option without changing the spell', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const cast = action({
      ref: 'spell:test/ember-bolt:test/mage',
      name: text('Ember Bolt'),
      source: 'spell',
      group: 'magic',
      ownerKind: 'spell',
      owner: 'test/ember-bolt',
      slotLevel: 1,
      slotPool: 'spellcasting',
      costs: [
        {
          kind: 'spell_slot',
          label: text('Slot 1'),
          resource: null,
          level: 1,
          amount: 1,
          pool: 'spellcasting',
        },
      ],
      metamagics: [
        {
          ref: 'test/quickened-spell',
          name: 'Quickened Spell',
          description: 'Change the casting time to a Bonus Action.',
          cost: 2,
          resource: 'test/sorcery-points',
          effect: { activation: 'bonus_action' },
        },
      ],
      steps: [step({ damage: [{ dice: '1d10', type: 'fire' }] })],
    });
    const ember = spell({
      ref: 'test/ember-bolt',
      name: 'Ember Bolt',
      level: 1,
      classRef: 'test/mage',
      castingTime: '1 action',
      range: '60 feet',
    });
    await seed(
      sheetWith({
        spells: [ember],
        actions: [cast],
        resources: [
          {
            ref: 'test/sorcery-points',
            name: 'Sorcery Points',
            classRef: 'test/sorcerer',
            featureRef: null,
            terms: [],
            maxByLevel: [],
            minimum: 0,
            recovery: [],
            level: 5,
            spent: 0,
            maxOverride: 4,
            shortRestGeneration: 0,
            longRestGeneration: 0,
          },
        ],
        spellSlotMax: [{ pool: 'spellcasting', level: 1, max: 2 }],
      }),
    );
    show('spells');

    const element = fixture.nativeElement as HTMLElement;
    const openPicker = [...element.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent?.includes('Cast with Metamagic'),
    );
    expect(openPicker).toBeTruthy();
    openPicker?.click();
    fixture.detectChanges();

    const picker = element.querySelector<HTMLElement>('.info-card');
    expect(picker?.textContent).toContain('Quickened Spell');
    expect(picker?.textContent).not.toContain('Change the casting time');

    picker?.querySelector<HTMLButtonElement>('.metamagic-choice')?.click();
    fixture.detectChanges();
    expect(picker?.textContent).toContain('Change the casting time');
    expect(ember.castingTime).toBe('1 action');

    picker?.querySelector<HTMLButtonElement>('.actions button')?.click();
    fixture.detectChanges();

    expect(component.sheet()?.resources[0].spent).toBe(2);
    expect(
      component.sheet()?.rollLog.some((entry) => entry.messageKey === 'sheet.log.metamagic'),
    ).toBe(true);
    expect(component.metamagicCast()).toBeNull();
  });

  it('rolls a spell attack from its hit cell', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const cast = action({
      ref: 'spell:test/ember-bolt:test/mage',
      name: text('Ember Bolt'),
      source: 'spell',
      group: 'magic',
      ownerKind: 'spell',
      owner: 'test/ember-bolt',
      slotLevel: 1,
      slotPool: 'spellcasting',
      costs: [],
      steps: [step({ kind: 'attack', proficiency: 'spell' })],
    });
    const ember = spell({
      ref: 'test/ember-bolt',
      name: 'Ember Bolt',
      level: 1,
      classRef: 'test/mage',
    });
    await seed(
      sheetWith({
        spells: [ember],
        actions: [cast],
        spellSlotMax: [{ pool: 'spellcasting', level: 1, max: 1 }],
      }),
    );
    show('spells');

    const hit = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      '.hit-cell .roll-box',
    );
    expect(hit).toBeTruthy();
    hit?.click();
    fixture.detectChanges();

    const entry = component.sheet()?.rollLog[0];
    expect(entry).toBeDefined();
    expect(entry?.detail).toBe('natural 1');
  });

  it('tracks a free-cast pool and lets the player cast again at zero', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const cast = action({
      ref: 'spell:test/ember-bolt:test/mage',
      name: text('Ember Bolt'),
      source: 'spell',
      group: 'magic',
      ownerKind: 'spell',
      owner: 'test/ember-bolt',
      slotLevel: 1,
      slotPool: 'spellcasting',
      costs: [
        {
          kind: 'resource',
          label: text('Free use'),
          resource: 'test/signature-pool',
          level: null,
          amount: 1,
          pool: null,
        },
      ],
      steps: [step({ damage: [{ dice: '1d10', type: 'fire' }] })],
    });
    const ember = spell({
      ref: 'test/ember-bolt',
      name: 'Ember Bolt',
      level: 1,
      classRef: 'test/mage',
    });
    await seed(
      sheetWith({
        spells: [ember],
        actions: [cast],
        resources: [
          {
            ref: 'test/signature-pool',
            name: 'Signature Spells',
            classRef: 'test/mage',
            featureRef: 'test/signature',
            terms: [],
            maxByLevel: [],
            minimum: 0,
            recovery: [],
            level: 20,
            spent: 0,
            maxOverride: 1,
            shortRestGeneration: 0,
            longRestGeneration: 0,
          },
        ],
      }),
    );

    component.castSpell(ember, 1);
    expect(component.sheet()?.resources[0].spent).toBe(1);
    expect(component.spellRow(ember, 1).uses).toBe('0/1');

    component.clearRoll();
    component.castSpell(ember, 1);
    expect(component.sheet()?.resources[0].spent).toBe(1);
    expect(component.spellRow(ember, 1).uses).toBe('0/1');
    expect((component.sheet()?.rollLog ?? []).length).toBeGreaterThan(1);
  });

  it('reads a feature in the pane beside the list', async () => {
    open();
    await seed(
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
    const head = element.querySelector<HTMLButtonElement>('.feature-head')!;
    expect(element.querySelector('.feature .prose')).toBeNull();

    head.click();
    fixture.detectChanges();

    expect(component.conditionInfo()?.name).toBe(head.querySelector('strong')?.textContent);
    expect(component.conditionInfo()?.sections).toHaveLength(2);
    expect(component.conditionInfo()?.sections[1].label).toContain('At Higher Levels');
  });

  it('equips from the sheet, so the armour class reads the saved rows', async () => {
    open();
    const character = {
      ...emptyCharacter('test-uuid', 'Seer'),
      hp: { max: 10, current: 10, temp: 0 },
      items: [{ item: 'test/chain', quantity: 1, equipped: false, attuned: false }],
    };
    await seed(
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
            description: null,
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

  it('puts the count back in the quantity box when what was typed is not one', async () => {
    open();
    const base = sheetWith();
    await seed(
      sheetWith({
        character: {
          ...base.character,
          items: [{ item: 'test/rope', quantity: 4, equipped: false, attuned: false }],
        },
      }),
    );
    component.selectView('inventory');
    fixture.detectChanges();

    const box = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
      '.inventory-qty',
    )!;
    box.value = '0';
    box.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(box.value).toBe('4');
    expect(component.sheet()?.character.items[0].quantity).toBe(4);
  });

  it('asks before it takes an item out of the inventory', async () => {
    open();
    const base = sheetWith();
    await seed(
      sheetWith({
        character: {
          ...base.character,
          items: [{ item: 'test/rope', quantity: 4, equipped: false, attuned: false }],
        },
      }),
    );
    show('inventory');
    const element = fixture.nativeElement as HTMLElement;
    const press = (selector: string): void => {
      element.querySelector<HTMLElement>(selector)!.click();
      fixture.detectChanges();
    };

    press('.inventory-remove');
    press('.removal-cancel');
    expect(component.sheet()?.character.items).toHaveLength(1);

    press('.inventory-remove');
    press('.removal-confirm');
    expect(component.sheet()?.character.items).toEqual([]);
  });

  it('holds the five coins, gains and spends one kind, and says when there is too little', async () => {
    open();
    const base = sheetWith();
    await seed(sheetWith({ character: { ...base.character, goldCp: 200 } }));
    show('inventory');
    const element = fixture.nativeElement as HTMLElement;
    const held = (): (string | undefined)[] =>
      Array.from(element.querySelectorAll('.coin strong')).map((value) => value.textContent?.trim());
    const press = (selector: string): void => {
      element.querySelector<HTMLElement>(selector)!.click();
      fixture.detectChanges();
    };
    const type = (value: string): void => {
      const box = element.querySelector<HTMLInputElement>('.coin-amount')!;
      box.value = value;
      box.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };

    expect(held()).toEqual(['0', '2', '0', '0', '0']);
    type('3');
    press('.coin-gain');
    expect(held()).toEqual(['0', '5', '0', '0', '0']);

    type('9');
    press('.coin-spend');
    expect(element.querySelector('.coin-short')).not.toBeNull();
    expect(component.sheet()?.character.goldCp).toBe(500);

    type('1');
    press('.coin-spend');
    expect(held()).toEqual(['0', '4', '0', '0', '0']);
    expect(element.querySelector('.coin-short')).toBeNull();
  });

  it('groups features by owner, class before subclass before origin', async () => {
    open();
    await seed(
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

  it('nests chosen feature options under the feature that offered them', async () => {
    open();
    const character = {
      ...emptyCharacter('test-uuid', 'Seer'),
      hp: { max: 10, current: 10, temp: 0 },
      featureChoices: [
        {
          feature: 'test/metamagic',
          choiceKey: 'options',
          pickNo: 1,
          payload: { feature: 'test/careful' },
        },
        {
          feature: 'test/metamagic',
          choiceKey: 'options',
          pickNo: 2,
          payload: { feature: 'test/distant' },
        },
      ],
    };
    await seed(
      sheetWith({
        character,
        features: [
          feature({
            ref: 'test/metamagic',
            name: 'Metamagic',
            description: 'Choose options.',
            level: 2,
          }),
          feature({
            ref: 'test/careful',
            name: 'Careful',
            description: 'Spend a point to spare allies.',
            level: 2,
          }),
          feature({
            ref: 'test/distant',
            name: 'Distant',
            description: 'Spend a point to double the range.',
            level: 2,
          }),
        ],
      }),
    );

    expect(component.featureCount()).toBe(1);
    const parent = component.featureGroups()[0].rows[0];
    expect(parent.ref).toBe('test/metamagic');
    expect(featureText(component.sheet()!, parent).map((text) => text.title)).toEqual([
      'Careful',
      'Distant',
    ]);
    expect(component.chosenOptionNames(parent)).toBe('Careful · Distant');
    expect(featureText(component.sheet()!, component.sheet()!.features[1])[0].title).toBeNull();
  });

  it('shows the identity fields the player filled in and the XP mode', async () => {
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
    await seed(sheetWith({ character }));

    expect(component.identityRows().map((row) => row.label)).toEqual([
      'Alignment',
      'Backstory',
    ]);
    expect(component.experienceText()).toBe('Milestone levelling');

    await seed(
      sheetWith({ character: { ...character, experiencePoints: 300 } }),
    );
    expect(component.experienceText()).toBe('300 XP');
  });

  it('warns when worn armour is outside the training list', async () => {
    open();
    await seed(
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
            description: null,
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
          weaponLimits: [],
          tools: [],
          languages: [],
        },
      }),
    );

    expect(component.untrainedArmour().map((row) => row.name)).toEqual(['Plate']);
  });

  it('spends one piece of ammunition per attack', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const bow = action({
      ref: 'weapon:test/bow',
      name: text('Shortbow'),
      group: 'attack',
      ammunition: 'test/arrow',
      steps: [step({ damage: [{ dice: '1d6', type: 'piercing' }] })],
    });
    await seed(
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

    component.clearRoll();
    component.rollStep(bow, bow.steps[0]);
    expect(component.sheet()?.character.items[1].quantity).toBe(0);
  });

  it('removes the effect when concentration ends by choice', async () => {
    open();
    await seed(
      sheetWith({
        concentration: concentrating('Ember Veil'),
        activeEffects: [emberVeil('Ember Veil')],
      }),
    );

    component.endConcentration();

    expect(component.sheet()?.concentration).toBeNull();
    expect(component.sheet()?.activeEffects).toEqual([]);
  });

  it('prints an upcast row under the slot level it spends', async () => {
    open();
    const emberBolt = spell({
      ref: 'test/ember-bolt',
      name: 'Ember Bolt',
      level: 1,
      classRef: 'test/mage',
      scaling: [
        { level: 2, damage: [{ dice: '2d6', type: 'fire' }], heal: null, note: null },
        { level: 3, damage: [{ dice: '3d6', type: 'fire' }], heal: null, note: null },
      ],
    });
    const cast = action({
      ref: 'spell:test/ember-bolt:test/mage',
      name: text('Ember Bolt'),
      source: 'spell',
      group: 'magic',
      slotLevel: 1,
      slotPool: 'spellcasting',
    });
    await seed(
      sheetWith({
        spells: [emberBolt],
        actions: [cast],
        spellSlotMax: [
          { pool: 'spellcasting', level: 1, max: 2 },
          { pool: 'spellcasting', level: 2, max: 1 },
        ],
      }),
    );

    const groups = component.spellGroupsByLevel();
    expect(groups.map((group) => group.level)).toEqual([1, 2]);
    expect(groups[1].rows.map((row) => row.spell.name)).toEqual(['Ember Bolt']);
  });

  it('does not invent slot levels between the base and a pact slot', async () => {
    open();
    const hex = spell({
      ref: 'test/hex',
      name: 'Hex',
      level: 1,
      classRef: 'test/warlock',
    });
    const cast = action({
      ref: 'spell:test/hex:test/warlock',
      name: text('Hex'),
      source: 'spell',
      group: 'magic',
      slotLevel: 1,
      slotPool: 'pact',
    });
    await seed(
      sheetWith({
        spells: [hex],
        actions: [cast],
        spellSlotMax: [{ pool: 'pact', level: 3, max: 2 }],
      }),
    );

    expect(component.spellGroupsByLevel().map((group) => group.level)).toEqual([3]);
  });

  it('casts at the chosen slot level with its row and slot spend in the log', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const fireball = action({
      ref: 'spell:test/fireball:test/mage',
      name: text('Fireball'),
      source: 'spell',
      group: 'magic',
      slotLevel: 1,
      slotPool: 'spellcasting',
      costs: [
        {
          kind: 'spell_slot',
          label: text('Level 1 slot'),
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
    const slots = [{ pool: 'spellcasting' as const, level: 2, max: 1 }];
    await seed(sheetWith({ actions: [fireball], spellSlotMax: slots }));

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

  it('pairs the short abilities and lays all six in one grid', async () => {
    open();
    await seed(sheetWith());

    expect(component.abilityGroups().map((row) => row.ability)).toEqual([
      'STR',
      'CON',
      'DEX',
      'CHA',
      'INT',
      'WIS',
    ]);

    show('features');
    const grids = (fixture.nativeElement as HTMLElement).querySelectorAll('.ability-grid');
    expect(grids).toHaveLength(1);
    expect(grids[0].querySelectorAll('.ability')).toHaveLength(6);
  });

  it('keeps the untrained-check bonus off the ability modifier', async () => {
    open();
    await seed(sheetWith({ effects: [jackOfAllTrades()] }));

    // The tile prints the score's modifier; the roll from it is the check that
    // adds the bonus.
    const strength = component.abilityGroups().find((row) => row.ability === 'STR');
    expect(strength?.modifier).toBe(0);
  });

  it('adds the untrained bonus to skill checks and initiative, not to a raw check', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    await seed(sheetWith({ effects: [jackOfAllTrades()] }));

    component.rollAbilityCheck('STR');
    expect(component.tumble.display()?.modifier).toBe(0);

    expect(component.derived()?.initiative).toBe(1);
    component.clearRoll();
    component.rollInitiative();
    expect(component.tumble.display()?.modifier).toBe(1);
    expect(component.sheet()?.rollLog[1]?.total).toBe(2);
  });

  it('does not stack the skill bonus on an Alert initiative', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    await seed(
      sheetWith({
        effects: [
          jackOfAllTrades(),
          sheetEffect({
            rollModifiers: [
              {
                scope: 'initiative',
                ability: null,
                kind: 'proficiency',
                amount: 0,
                dice: null,
                damageType: null,
                trigger: null,
                id: 0,
                limit: 'none',
                basis: null,
                multiplier: { numerator: 1, denominator: 1 },
                when: null,
              },
            ],
          }),
        ],
      }),
    );

    expect(component.derived()?.initiative).toBe(2);
    component.rollInitiative();
    expect(component.tumble.display()?.modifier).toBe(2);
  });

  const toolSheet = (): SheetData =>
    sheetWith({
      skills: [{ ref: 'srd-5.2.1/nature', name: 'Nature', ability: 'INT' }],
      character: {
        ...sheetWith().character,
        skills: [{ skill: 'srd-5.2.1/nature', proficient: true, expertise: false }],
      },
      training: {
        armourTypes: [],
        weaponCategories: [],
        weaponLimits: [],
        tools: [
          { ref: 'my-pack/kit', name: 'Kit', ability: 'INT' },
          { ref: 'my-pack/old', name: 'Old Tool', ability: null },
        ],
        languages: [],
      },
    });

  const openTool = async (): Promise<HTMLElement> => {
    open();
    await seed(toolSheet());
    show('features');
    const page = fixture.nativeElement as HTMLElement;
    page.querySelector<HTMLElement>('[aria-label="Roll Kit"]')!.click();
    fixture.detectChanges();
    return page;
  };

  it('gives a roll button only to a tool that states its ability', async () => {
    const page = await openTool();

    expect(page.querySelector('[aria-label="Roll Old Tool"]')).toBeNull();
    expect(page.textContent).toContain('Old Tool');
  });

  it('opens a tool check on the matching skill, with Advantage', async () => {
    const page = await openTool();

    expect(page.querySelector('.roll-skills')?.textContent).toContain('No skill');
    expect(component.chosenSkill()).toBe('srd-5.2.1/nature');
    expect(component.chosenMode()).toBe('advantage');

    component.confirmRoll();
    expect(component.tumble.display()?.dice).toHaveLength(2);
  });

  it('drops back to a plain roll on No skill', async () => {
    await openTool();

    component.pickSkill('');
    expect(component.chosenSkill()).toBeNull();
    expect(component.chosenMode()).toBe('normal');

    component.confirmRoll();
    expect(component.tumble.display()?.dice).toHaveLength(1);
  });

  it('sums only the kept die of two, each where it landed', async () => {
    vi.spyOn(Math, 'random').mockReturnValueOnce(0.3).mockReturnValueOnce(0.7);
    open();
    await seed(sheetWith({ effects: [advantageOnChecks()] }));

    component.rollAbilityCheck('STR');
    component.confirmRoll();

    const shown = component.tumble.display();
    expect(shown?.dice.map((die) => [die.value, die.kept, die.counted])).toEqual([
      [7, false, false],
      [15, true, true],
    ]);
    expect(shown?.modifier).toBe((shown?.total ?? 0) - 15);
  });

  it('asks before an effect gives advantage, and cancelling records nothing', async () => {
    open();
    await seed(sheetWith({ effects: [advantageOnChecks()] }));

    component.rollAbilityCheck('STR');
    expect(component.pendingRoll()?.suggested).toBe('advantage');
    expect(component.tumble.display()).toBeNull();

    component.cancelRoll();
    expect(component.pendingRoll()).toBeNull();
    expect(component.sheet()?.rollLog).toEqual([]);
  });

  it('puts the focus on Roll, so Enter confirms and Escape cancels', async () => {
    open();
    await seed(sheetWith({ effects: [advantageOnChecks()] }));

    component.rollAbilityCheck('STR');
    fixture.detectChanges();

    expect(document.activeElement?.textContent?.trim()).toBe('Roll');
  });

  it('rolls one die when the player overrules the effect, and says so nowhere', async () => {
    open();
    await seed(sheetWith({ effects: [advantageOnChecks()] }));

    component.rollAbilityCheck('STR');
    component.chosenMode.set('normal');
    component.confirmRoll();

    expect(component.tumble.display()?.dice).toHaveLength(1);
    expect(component.sheet()?.rollLog[0]?.detail).toBeNull();
  });

  it('rolls two dice unasked under always, the character over the app', async () => {
    advantageDefaults = { ability_check: 'always' };
    open();
    await seed(sheetWith({}));

    component.rollAbilityCheck('STR');
    expect(component.tumble.display()?.dice).toHaveLength(2);
    expect(component.tumble.display()?.why).toContain('app default');

    component.setRollPreference('ability_check', 'never');
    component.clearRoll();
    component.rollAbilityCheck('STR');
    expect(component.tumble.display()?.dice).toHaveLength(1);
  });

  function mend(overrides: Partial<ActionStep> = {}) {
    const heal = step({
      kind: 'heal',
      dice: '2d8',
      damage: [],
      healsSelf: true,
      askOnSelf: true,
      ...overrides,
    });
    return action({ name: text('Mend'), steps: [heal] });
  }

  async function hurt(current: number, temp = 0) {
    const sheet = component.sheet()!;
    await seed({
      ...sheet,
      character: { ...sheet.character, hp: { max: 20, current, temp } },
    });
  }

  it('heals the caster up to the maximum once they say it lands on them', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const cast = mend();
    await seed(sheetWith({ actions: [cast] }));
    await hurt(19);

    component.rollStep(cast, cast.steps[0]);
    expect(component.sheet()?.character.hp.current).toBe(19);
    component.confirmTarget(true);

    expect(component.sheet()?.character.hp.current).toBe(20);
  });

  it('leaves hit points alone when the heal goes to someone else', async () => {
    open();
    const cast = mend();
    await seed(sheetWith({ actions: [cast] }));
    await hurt(5);

    component.rollStep(cast, cast.steps[0]);
    component.confirmTarget(false);

    expect(component.sheet()?.character.hp.current).toBe(5);
    expect(component.sheet()?.rollLog).toHaveLength(1);
  });

  it('keeps the larger pool of temporary hit points', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const cast = mend({ temporary: true, askOnSelf: false });
    await seed(sheetWith({ actions: [cast] }));
    await hurt(5, 9);

    component.rollStep(cast, cast.steps[0]);
    expect(component.sheet()?.character.hp).toMatchObject({ current: 5, temp: 9 });
    await hurt(5, 1);
    component.clearRoll();
    component.rollStep(cast, cast.steps[0]);

    expect(component.sheet()?.character.hp).toMatchObject({ current: 5, temp: 2 });
  });

  it('asks before healing from the spell’s row, and spends no slot', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const { spell: cure, cast } = damagingConcentration();
    await seed(
      sheetWith({
        spells: [cure],
        actions: [{ ...cast, steps: mend().steps }],
        spellSlotMax: [{ pool: 'spellcasting', level: 1, max: 2 }],
      }),
    );
    await hurt(5);

    component.flow().spellExtra(component.spellExtras(component.spellRow(cure, 1))[0]);
    component.confirmTarget(true);

    expect(component.sheet()?.character.hp.current).toBe(7);
    expect(component.sheet()?.spellSlots).toEqual([]);
  });

  function wardCast() {
    const ward = step({
      kind: 'apply_effect',
      label: text('Ward'),
      effect: 'pack/ward',
      concentration: true,
      askOnSelf: true,
    });
    return action({ name: text('Ward'), steps: [ward] });
  }

  it('puts the effect on the sheet when the caster is the target', async () => {
    open();
    const cast = wardCast();
    await seed(sheetWith({ actions: [cast] }));

    component.rollStep(cast, cast.steps[0]);
    expect(component.sheet()?.activeEffects).toEqual([]);
    component.confirmTarget(true);

    expect(component.sheet()?.activeEffects.map((effect) => effect.effect)).toEqual(['pack/ward']);
    expect(component.pendingTarget()).toBeNull();
  });

  it('holds concentration but changes nothing when someone else is the target', async () => {
    open();
    const cast = wardCast();
    await seed(sheetWith({ actions: [cast] }));

    component.rollStep(cast, cast.steps[0]);
    component.confirmTarget(false);

    expect(component.sheet()?.concentration?.name).toBe('Ward');
    expect(component.sheet()?.activeEffects.map((effect) => effect.effect)).toEqual([null]);
  });

  it('casts nothing when the question about the target is cancelled', async () => {
    open();
    const cast = wardCast();
    await seed(sheetWith({ actions: [cast] }));

    component.rollStep(cast, cast.steps[0]);
    component.cancelTarget();

    expect(component.sheet()?.activeEffects).toEqual([]);
    expect(component.sheet()?.rollLog).toEqual([]);
  });

  it('asks about the target after the concentration to replace', async () => {
    open();
    const cast = wardCast();
    await seed(
      sheetWith({ actions: [cast], concentration: concentrating('Ember Veil') }),
    );

    component.rollStep(cast, cast.steps[0]);
    expect(component.pendingTarget()).toBeNull();
    component.confirmReplace();

    expect(component.pendingTarget()).not.toBeNull();
  });

  it('spends no slot on a cast cancelled at the prompt', async () => {
    advantageDefaults = { spell_attack: 'ask' };
    open();
    const cast = damagingConcentration().cast;
    const bolt = { ...cast, steps: [step({ proficiency: 'spell' })] };
    await seed(sheetWith({ actions: [bolt] }));

    component.rollStep(bolt, bolt.steps[0]);
    component.cancelRoll();

    expect(component.sheet()?.spellSlots).toEqual([]);
  });

  it('adds the untrained bonus when rolling a skill', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    await seed(sheetWith({ effects: [jackOfAllTrades()] }));
    const skill: SkillSummary = {
      ref: 'test/skill',
      name: 'Test Skill',
      ability: 'STR',
      proficient: false,
      expertise: false,
      modifier: 1,
    };

    component.rollSkill(skill);

    expect(component.tumble.display()?.modifier).toBe(1);
    expect(component.sheet()?.rollLog[0]?.total).toBe(2);
  });

  it('puts a healing item first, then magic and the dearest, and hides Attune where it cannot apply', async () => {
    open();
    const carried = (
      ref: string,
    ): { item: string; quantity: number; equipped: boolean; attuned: boolean } => ({
      item: ref,
      quantity: 1,
      equipped: false,
      attuned: false,
    });
    await seed(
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
            description: null,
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
            description: null,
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
            description: null,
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
            description: null,
            armour: null,
            weapon: null,
          },
        ],
        actions: [
          action({
            ref: 'item:test/potion',
            name: text('Potion of Healing'),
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

  it('switches the hit-point card to death saves at 0 and records the roll', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    await seed(
      sheetWith({
        character: {
          ...emptyCharacter('test-uuid', 'Seer'),
          hp: { max: 10, current: 0, temp: 0 },
        },
      }),
    );
    show('features');
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('.death-saves')).not.toBeNull();

    component.rollDeathSave();
    expect(component.tumble.rolling()).toBe(true);
    expect(component.sheet()?.combat.deathSaveFailures).toBe(0);

    vi.advanceTimersByTime(1000);
    expect(component.tumble.rolling()).toBe(false);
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

  it('records the death save when the player dismisses the tumble', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    await seed(
      sheetWith({
        character: {
          ...emptyCharacter('test-uuid', 'Seer'),
          hp: { max: 10, current: 0, temp: 0 },
        },
      }),
    );

    component.rollDeathSave();
    component.clearRoll();

    expect(component.sheet()?.combat.deathSaveFailures).toBe(2);
  });

  it('stops the saves at three successes and restarts them when the stable character is hit', async () => {
    open();
    await seed(
      sheetWith({
        character: {
          ...emptyCharacter('test-uuid', 'Seer'),
          hp: { max: 10, current: 0, temp: 0 },
        },
        combat: {
          round: 0,
          turn: 0,
          active: false,
          deathSaveSuccesses: 3,
          deathSaveFailures: 0,
        },
      }),
    );
    show('features');

    const element = fixture.nativeElement as HTMLElement;
    const roll = element.querySelector<HTMLButtonElement>('.death-saves .actions button');
    expect(roll?.disabled).toBe(true);
    component.rollDeathSave();
    expect(component.sheet()?.combat.deathSaveFailures).toBe(0);

    component.adjustDeathSave('failure', 1);
    expect(component.sheet()?.combat.deathSaveSuccesses).toBe(0);
    expect(component.sheet()?.combat.deathSaveFailures).toBe(1);
    expect(component.deathOutcome()).toBe('rolling');
  });

  it('stops the saves at three failures', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    await seed(
      sheetWith({
        character: {
          ...emptyCharacter('test-uuid', 'Seer'),
          hp: { max: 10, current: 0, temp: 0 },
        },
        combat: {
          round: 0,
          turn: 0,
          active: false,
          deathSaveSuccesses: 0,
          deathSaveFailures: 3,
        },
      }),
    );
    show('features');

    const element = fixture.nativeElement as HTMLElement;
    const roll = element.querySelector<HTMLButtonElement>('.death-saves .actions button');
    expect(roll?.disabled).toBe(true);

    component.rollDeathSave();
    expect(component.sheet()?.character.hp.current).toBe(0);
    expect(component.sheet()?.combat.deathSaveFailures).toBe(3);
  });

  it('adds a death save failure when damage lands at 0 hit points', async () => {
    open();
    await seed(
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

  it('writes the message a log row was phrased with beside its words', async () => {
    open();
    await seed(sheetWith());
    component.damageAmount.set(3);

    component.takeDamage();

    expect(component.sheet()?.rollLog[0]).toMatchObject({
      label: 'Damage: 3',
      messageKey: 'sheet.log.damage',
      values: { amount: 3 },
    });
  });

  it('shows a stored message, and keeps the label when the key is gone', async () => {
    open();
    const row = (
      overrides: Partial<CharacterRollLogEntry> = {},
    ): CharacterRollLogEntry => ({
      id: 0,
      createdAt: '',
      label: 'The words it was written with',
      messageKey: null,
      values: null,
      kind: 'other',
      formula: null,
      total: null,
      detail: null,
      detailKey: null,
      seed: null,
      sourceName: null,
      ...overrides,
    });
    await seed(
      sheetWith({
        rollLog: [
          row({ messageKey: 'sheet.log.damage', values: { amount: 4 } }),
          row({ messageKey: 'sheet.log.retired' }),
          row({ label: 'Ember Bolt attack' }),
        ],
      }),
    );
    fixture.detectChanges();

    const labels = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('.log-label'),
    ).map((node) => (node.textContent ?? '').trim());

    expect(labels).toEqual([
      'Ember Bolt attack',
      'The words it was written with',
      'Damage: 4',
    ]);
  });

  it('keeps a log-only action as a mention and gives an attack its own row', async () => {
    open();
    const dash = action({
      ref: 'core/dash',
      key: 'dash',
      name: text('Dash'),
      group: 'standard',
      ownerKind: 'character',
      owner: 'core',
      steps: [step({ kind: 'note', label: text('Gain extra movement.') })],
    });
    const attack = action({
      ref: 'weapon:test/sword',
      name: text('Longsword'),
      group: 'attack',
      ownerKind: 'item',
      owner: 'test/sword',
      steps: [step({ damage: [{ dice: '1d8', type: 'slashing' }] })],
    });
    await seed(sheetWith({ actions: [dash, attack] }));

    show('actions');
    const groups = component.actionGroups();
    const standard = groups.find((group) => group.group === 'standard');
    expect(standard?.rows).toEqual([]);
    expect(standard?.mentions.map((entry) => renderDisplay(EN, entry.name))).toEqual([
      'Dash',
    ]);

    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('.mention')?.textContent).toContain('Dash');
    expect(element.querySelector('.action-table .attack-title strong')?.textContent).toContain(
      'Longsword',
    );
  });

  it('prints the uses left in the pool an action spends', async () => {
    open();
    const rage = action({
      name: text('Rage'),
      costs: [
        {
          kind: 'resource',
          label: text('Rage'),
          resource: 'test/rage',
          level: null,
          amount: 1,
          pool: null,
        },
      ],
      steps: [step()],
    });
    await seed(
      sheetWith({
        actions: [rage],
        resources: [
          {
            ref: 'test/rage',
            name: 'Rage',
            classRef: 'test/barbarian',
            featureRef: null,
            terms: [],
            maxByLevel: [],
            minimum: 0,
            recovery: [],
            level: 1,
            spent: 1,
            maxOverride: 3,
            shortRestGeneration: 0,
            longRestGeneration: 0,
          },
        ],
      }),
    );

    expect(component.actionUses(rage)).toBe('2/3');
  });

  it('says how many long rests a spent use still waits for', async () => {
    open();
    const wish = action({
      name: text('Greater Divine Intervention'),
      costs: [
        {
          kind: 'resource',
          label: text('Greater Divine Intervention'),
          resource: 'test/wish',
          level: null,
          amount: 1,
          pool: null,
        },
      ],
      steps: [step()],
    });
    await seed(
      sheetWith({
        actions: [wish],
        resources: [
          {
            ref: 'test/wish',
            name: 'Greater Divine Intervention',
            classRef: 'test/cleric',
            featureRef: null,
            terms: [],
            maxByLevel: [],
            minimum: 0,
            recovery: [{ event: 'long_rest', restDice: '2d4' }],
            level: 20,
            spent: 1,
            maxOverride: 1,
            shortRestGeneration: 0,
            longRestGeneration: 0,
            restsLeft: 5,
          },
        ],
      }),
    );

    expect(component.actionRestsLeft(wish)).toBe('5 long rests left');
  });

  it('prints a weapon row with its range and damage, and filters by kind', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const sword = action({
      ref: 'weapon:test/longsword',
      name: text('Longsword'),
      source: 'weapon',
      group: 'attack',
      ownerKind: 'item',
      owner: 'test/longsword',
      attacks: 2,
      range: { normal: 5, long: null },
      steps: [step({ damage: [{ dice: '1d8', type: 'slashing' }] })],
    });
    const bolt = action({
      ref: 'spell:test/bolt',
      name: text('Bolt'),
      source: 'spell',
      group: 'magic',
      ownerKind: 'spell',
      owner: 'test/bolt',
      rangeText: '120 feet',
      steps: [step({ damage: [{ dice: '1d10', type: 'fire' }] })],
    });
    await seed(sheetWith({ actions: [sword, bolt] }));
    show('actions');

    const element = fixture.nativeElement as HTMLElement;
    const row = element.querySelector('.action-row');
    expect(row?.querySelector('.attack-title strong')?.textContent).toContain('Longsword');
    expect(row?.querySelector('.range-cell')?.textContent).toContain('5 ft.');
    expect(row?.querySelector('.hit-cell')?.textContent).toContain('+');
    expect(row?.querySelector('.damage-cell')?.textContent).toContain('1d8');

    const chips = Array.from(element.querySelectorAll<HTMLButtonElement>('.filter-chip'));
    chips.find((chip) => (chip.textContent ?? '').trim() === 'Attack')?.click();
    fixture.detectChanges();

    expect(element.querySelectorAll('.action-row').length).toBe(1);
    expect(element.textContent).toContain('Longsword');
    expect(element.textContent).not.toContain('Bolt');
  });

  it('shows a reaction button and logs what the rule produced', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const blank = emptyCharacter('test-uuid', 'Seer');
    const monk = {
      ...blank,
      hp: { max: 30, current: 30, temp: 0 },
      abilities: blank.abilities.map((entry) => {
        if (entry.ability !== 'DEX') return entry;
        return { ...entry, base: 16 };
      }),
      classes: [{ class: 'test/monk', level: 6, subclass: null }],
    };
    const dodge = action({
      ref: 'test/uncanny-dodge',
      name: text('Uncanny Dodge'),
      activation: 'reaction',
      mitigation: {
        trigger: 'hit',
        operation: 'half',
        dice: null,
        ability: null,
        classRef: null,
        multiplier: 1,
      },
    });
    const deflect = action({
      ref: 'test/deflect-attacks',
      name: text('Deflect Attacks'),
      activation: 'reaction',
      mitigation: {
        trigger: 'hit',
        operation: 'reduce',
        dice: '1d10',
        ability: 'DEX',
        classRef: 'test/monk',
        multiplier: 1,
      },
    });
    const indomitable = action({
      ref: 'test/indomitable',
      name: text('Indomitable'),
      activation: 'reaction',
      reroll: {
        trigger: 'save_failed',
        bonusKind: 'class_level',
        amount: null,
        ability: null,
        classRef: 'test/monk',
      },
    });
    await seed(
      sheetWith({ character: monk, actions: [dodge, deflect, indomitable] }),
    );
    show('actions');

    const element = fixture.nativeElement as HTMLElement;
    const buttons = Array.from(element.querySelectorAll('.reaction-cell button'));
    expect(buttons.map((button) => button.textContent?.trim())).toEqual([
      'Half',
      'Reduce',
      'Reroll',
    ]);

    component.runReaction(dodge);
    expect(latestLog(component.sheet()?.rollLog ?? [])?.messageKey).toBe(
      'sheet.log.reactionHalf',
    );

    component.clearRoll();
    component.runReaction(deflect);
    expect(latestLog(component.sheet()?.rollLog ?? [])).toMatchObject({
      messageKey: 'sheet.log.reactionReduce',
      formula: '1d10',
      total: 10,
      values: { action: 'Deflect Attacks', amount: 10 },
    });

    component.clearRoll();
    component.runReaction(indomitable);
    expect(latestLog(component.sheet()?.rollLog ?? [])).toMatchObject({
      messageKey: 'sheet.log.reactionReroll',
      formula: 'd20',
      total: 7,
      values: { action: 'Indomitable', bonus: '+6' },
    });
  });

  it('moves an action to the activation an effect grants', async () => {
    open();
    const dash = action({
      ref: 'core/dash',
      key: 'dash',
      name: text('Dash'),
      source: 'core',
      group: 'standard',
      activation: 'action',
      steps: [step({ kind: 'note', label: text('Dash rule') })],
    });
    const cunning = sheetEffect({
      ref: 'test/cunning-action',
      name: 'Cunning Action',
      actionOverrides: [{ action: 'dash', activation: 'bonus_action' }],
    });
    await seed(sheetWith({ actions: [dash], effects: [cunning] }));
    show('actions');

    expect(component.activationOf(dash)).toBe('bonus_action');
    expect(component.actionSubtitle(dash)).toContain('Bonus action');
    expect(component.actionSubtitle(dash)).toContain('Cunning Action');

    const element = fixture.nativeElement as HTMLElement;
    const button = element.querySelector<HTMLButtonElement>('.reaction-cell button');
    expect(button?.textContent?.trim()).toBe('Use');

    button?.click();
    fixture.detectChanges();
    expect(latestLog(component.sheet()?.rollLog ?? [])).toMatchObject({
      messageKey: 'sheet.log.actionOverride',
      values: { action: 'Dash', activation: 'Bonus action' },
    });
  });

  it('prints the extra speeds and senses in the glance', async () => {
    open();
    const blank = emptyCharacter('test-uuid', 'Seer');
    await seed(
      sheetWith({
        character: { ...blank, hp: { max: 10, current: 10, temp: 0 } },
        speed: 30,
        effects: [
          sheetEffect({
            name: 'Roving',
            speeds: [
              { kind: 'climb', delta: 0 },
              { kind: 'swim', delta: 0 },
            ],
          }),
          sheetEffect({
            name: 'Feral Senses',
            ref: 'test/feral-senses',
            senses: [{ kind: 'blindsight', rangeFeet: 30 }],
          }),
        ],
      }),
    );
    show('features');

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Speeds');
    expect(text).toContain('Climbing 30 ft');
    expect(text).toContain('Swimming 30 ft');
    expect(text).toContain('Senses');
    expect(text).toContain('Blindsight 30 ft');
  });

  it('casts a spell from its own row on the Spells tab', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const bolt = action({
      ref: 'spell:test/ember-bolt:test/mage',
      name: text('Ember Bolt'),
      source: 'spell',
      group: 'magic',
      ownerKind: 'spell',
      owner: 'test/ember-bolt',
      slotLevel: 0,
      slotPool: null,
      steps: [step({ label: text('Spell attack'), damage: [{ dice: '1d10', type: 'fire' }] })],
    });
    await seed(
      sheetWith({
        actions: [bolt],
        spells: [
          spell({ ref: 'test/ember-bolt', name: 'Ember Bolt', level: 0, classRef: 'test/mage' }),
        ],
      }),
    );
    show('spells');

    const element = fixture.nativeElement as HTMLElement;
    const cast = element.querySelector<HTMLButtonElement>('.action-row .cast-chip');
    expect(cast?.textContent).toContain('Cast');

    cast?.click();
    fixture.detectChanges();
    expect(component.sheet()?.rollLog.some((entry) => entry.label === 'Ember Bolt attack')).toBe(
      true,
    );
  });

  it('shows the dice the roll produced in the banner', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const bolt = action({
      steps: [step({ damage: [{ dice: '1d8', type: 'force' }] })],
    });
    await seed(sheetWith({ actions: [bolt] }));

    component.rollStep(bolt, bolt.steps[0]);

    expect(component.tumble.display()?.label).toBe('Fate Bolt attack');
    expect(component.tumble.display()?.dice).toEqual([{ sides: 20, value: 1 }]);
    expect(component.tumble.display()?.total).toBe(
      component.sheet()?.rollLog[0].total,
    );
    expect(component.tumble.shownDice()).toEqual([{ sides: 20, value: 1 }]);

    component.clearRoll();
    component.rollDamage(bolt, bolt.steps[0]);
    expect(component.tumble.display()?.label).toBe('Fate Bolt damage');
    expect(component.tumble.display()?.dice).toEqual([{ sides: 8, value: 1 }]);
  });

  it('adds proficiency to a save and not to a plain check', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const character = emptyCharacter('test-uuid', 'Seer');
    character.abilities = character.abilities.map((entry) =>
      entry.ability === 'DEX' ? { ...entry, proficient: true } : entry,
    );
    await seed(
      sheetWith({ character: { ...character, hp: { max: 10, current: 10, temp: 0 } } }),
    );

    component.rollAbilityCheck('DEX');
    const check = latestLog(component.sheet()?.rollLog ?? []);
    component.clearRoll();
    component.rollSavingThrow('DEX');
    const save = latestLog(component.sheet()?.rollLog ?? []);

    expect(check?.label).toBe('Dexterity check');
    expect(check?.total).toBe(1);
    expect(save?.label).toBe('Dexterity save');
    expect(save?.total).toBe((check?.total ?? 0) + component.proficiencyBonus(character));
  });

  it('gives each damage type its own line when damage is rolled', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    const bolt = action({
      steps: [
        step({
          damage: [
            { dice: '1d8', type: 'force' },
            { dice: '1d6', type: 'fire' },
          ],
        }),
      ],
    });
    await seed(sheetWith({ actions: [bolt] }));

    component.rollDamage(bolt, bolt.steps[0]);

    expect(component.tumble.display()?.label).toBe('Fate Bolt damage');
    expect(component.tumble.display()?.dice).toEqual([{ sides: 8, value: 1 }]);
    expect(component.tumble.display()?.extra).toEqual([
      { label: 'Fire', dice: [{ sides: 6, value: 1 }], modifier: 0, total: 1 },
    ]);
  });

  it('opens a spell\u2019s rules text from its name', async () => {
    open();
    await seed(sheetWith());
    const bolt = spell({
      name: 'Ember Bolt',
      description: 'A bolt of ember.\n\nAt Higher Levels. The bolt grows.',
    });

    component.showSpell(bolt);

    expect(component.conditionInfo()?.name).toBe('Ember Bolt');
    expect(component.conditionInfo()?.sections.map((section) => section.label)).toEqual([
      null,
      'At Higher Levels',
    ]);

    component.closeCondition();
    expect(component.conditionInfo()).toBeNull();
  });

  it('keeps the spellcasting summary inside the spell card', async () => {
    open();
    await seed(
      sheetWith({
        classes: [
          {
            ref: 'test/mage',
            name: 'Mage',
            level: 1,
            hitDie: 6,
            spellcastingAbility: 'INT',
            castingProgression: 'full',
          },
        ],
        spells: [spell({ classRef: 'test/mage' })],
      }),
    );
    show('spells');

    const middle = (fixture.nativeElement as HTMLElement).querySelector('.pane-mid')!;
    expect(Array.from(middle.querySelectorAll('.card-title'), (title) => title.textContent?.trim()))
      .toEqual(['Spells']);

    const strip = (fixture.nativeElement as HTMLElement).querySelector('.casting-strip');
    expect(strip?.textContent).toContain('Mage');
    expect(strip?.textContent).toContain('INT');
    expect(strip?.textContent).toContain('Save DC');
    expect(strip?.textContent).toContain('Attack');
  });

  it('names damage types, conditions and schools in the UI language', async () => {
    await TestBed.inject(LocaleService).setLocale('es');
    open();
    await seed(
      sheetWith({
        conditions: [
          { condition: 'srd-5.2.1/poisoned', remainingRounds: null, severity: 0 },
        ],
        spells: [spell({ name: 'Ember Bolt', school: 'evocation' })],
        skills: [
          {
            ref: 'srd-5.2.1/stealth',
            name: 'Stealth',
            ability: 'DEX',
          },
        ],
        training: {
          armourTypes: [],
          weaponCategories: [],
          weaponLimits: [],
          tools: [{ ref: 'srd-5.2.1/thieves-tools', name: "Thieves' Tools", ability: 'DEX' }],
          languages: [{ ref: 'srd-5.2.1/elvish', name: 'Elvish' }],
        },
      }),
    );

    expect(component.conditionName('srd-5.2.1/poisoned')).toBe('Envenenado');
    expect(component.trainingRows().flatMap((row) => row.values)).toContain('Élfico');
    expect(component.toolRows().map((tool) => tool.label)).toEqual(['Herramientas de ladrón']);

    show('features');
    const skillNames = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('.skill-name'),
    ).map((entry) => (entry.textContent ?? '').trim());
    expect(skillNames).toContain('Sigilo');

    const tags = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('.tag-name, .condition-name'),
    ).map((tag) => (tag.textContent ?? '').trim());
    expect(tags).toContain('Envenenado');
  });

  const downed = (): SheetData =>
    sheetWith({
      character: {
        ...emptyCharacter('test-uuid', 'Seer'),
        hp: { max: 10, current: 0, temp: 0 },
      },
    });

  const lastSave = (): SheetCombatSave | undefined => characters.saveCombatState.mock.lastCall?.[1];

  it('saves the last change when the sheet is left inside the save delay', async () => {
    open();
    await seed(sheetWith());
    component.damageAmount.set(3);
    component.takeDamage();

    fixture.destroy();

    expect(characters.saveCombatState).toHaveBeenCalledTimes(1);
    expect(lastSave()?.hp.current).toBe(7);
  });

  it('saves a death save still tumbling when the sheet is left', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    open();
    await seed(downed());
    component.rollDeathSave();

    fixture.destroy();

    expect(lastSave()?.combat.deathSaveFailures).toBe(2);
  });

  it('writes a tumbling death save before a rest, which a natural 20 lets start', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    open();
    await seed(downed());
    component.rollDeathSave();

    component.confirmLongRest();
    vi.advanceTimersByTime(1000);

    const keys = component.sheet()!.rollLog.map((entry) => entry.messageKey);
    expect(keys.at(0)).toBe('sheet.log.deathSave');
    expect(keys.length).toBeGreaterThan(1);
  });

  it('sends a failed save again on leaving', async () => {
    characters.saveCombatState.mockRejectedValueOnce(new Error('disk full'));
    open();
    await seed(sheetWith());
    component.damageAmount.set(3);
    component.takeDamage();
    await vi.advanceTimersByTimeAsync(400);
    expect(component.problems()).toEqual(['disk full']);

    fixture.destroy();

    expect(characters.saveCombatState).toHaveBeenCalledTimes(2);
  });

  it('says so when the changes are lost on leaving', async () => {
    const snackBar = TestBed.inject(MatSnackBar);
    const opened = vi.spyOn(snackBar, 'open');
    characters.saveCombatState.mockRejectedValueOnce(new Error('disk full'));
    open();
    await seed(sheetWith());
    component.damageAmount.set(3);
    component.takeDamage();

    fixture.destroy();
    await vi.advanceTimersByTimeAsync(0);

    expect(opened.mock.lastCall?.[0]).toContain('disk full');
  });

  it('clears the save message once a later save succeeds', async () => {
    characters.saveCombatState.mockRejectedValueOnce(new Error('disk full'));
    open();
    await seed(sheetWith());
    component.damageAmount.set(3);
    component.takeDamage();
    await vi.advanceTimersByTimeAsync(400);
    component.takeDamage();
    await vi.advanceTimersByTimeAsync(400);

    expect(component.problems()).toEqual([]);
  });

  it('says in the page language that the character is missing', async () => {
    open();
    await component.store().load();

    const message = TestBed.inject(LocaleService).t({
      key: 'sheet.noCharacter',
      values: { uuid: 'test-uuid' },
    });
    expect(component.problems()).toEqual([message]);
  });

  it('saves nothing when the sheet is left before it has loaded', () => {
    open();
    fixture.detectChanges();

    fixture.destroy();

    expect(characters.saveCombatState).not.toHaveBeenCalled();
  });

  it('ignores a roll while a result card is open', async () => {
    open();
    await seed(sheetWith());

    component.rollAbilityCheck('STR');
    component.rollAbilityCheck('DEX');

    expect(component.sheet()?.rollLog).toHaveLength(1);
  });

  it('asks the next owed save when the card is closed', async () => {
    open();
    await seed(
      sheetWith({
        character: {
          ...emptyCharacter('test-uuid', 'Seer'),
          hp: { max: 40, current: 40, temp: 0 },
        },
        concentration: concentrating('Ember Veil'),
      }),
    );
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    component.damageAmount.set(4);
    component.takeDamage();
    component.takeDamage();

    component.rollConcentrationSave();
    expect(component.pendingConcentrationSave()).toBeNull();
    component.clearRoll();

    expect(component.pendingConcentrationSave()?.dc).toBe(10);
  });

  it('does not hold up the next roll over an entry with no card', async () => {
    open();
    const dash = action({ key: 'dash', name: text('Dash') });
    const nimble = sheetEffect({
      actionOverrides: [{ action: 'dash', activation: 'bonus_action' }],
    });
    await seed(sheetWith({ actions: [dash], effects: [nimble] }));

    component.runOverride(dash);
    component.rollAbilityCheck('STR');

    expect(component.sheet()?.rollLog).toHaveLength(2);
  });

  const emberBolt = () =>
    spell({ ref: 'test/ember-bolt', name: 'Ember Bolt', level: 1, classRef: 'test/mage' });

  const boltRow = () =>
    action({
      ref: 'spell:test/ember-bolt:test/mage',
      name: text('Ember Bolt'),
      source: 'spell',
      group: 'magic',
      ownerKind: 'spell',
      owner: 'test/ember-bolt',
      slotLevel: 1,
      slotPool: 'spellcasting',
      costs: [
        { kind: 'spell_slot', pool: 'spellcasting', level: 1, amount: 1 } as never,
      ],
      steps: [step({ proficiency: 'spell' })],
    });

  const boltSheet = (overrides: Partial<SheetData> = {}): SheetData =>
    sheetWith({
      spells: [emberBolt()],
      actions: [boltRow()],
      spellSlotMax: [
        { pool: 'spellcasting', level: 1, max: 1 },
        { pool: 'spellcasting', level: 2, max: 1 },
      ],
      ...overrides,
    });

  const spentAt = (slotLevel: number) => ({
    pool: 'spellcasting' as const,
    slotLevel,
    spent: 1,
    shortRestGeneration: 0,
    longRestGeneration: 0,
  });

  const buttons = (selector: string): HTMLButtonElement[] =>
    Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>(selector),
    );

  it('offers Use on a row that only heals', async () => {
    open();
    const wind = action({
      ref: 'test/wind',
      name: text('Second Wind'),
      steps: [step({ kind: 'heal', dice: '1d10' })],
    });
    await seed(sheetWith({ actions: [wind] }));
    show('actions');

    const use = buttons('.reaction-cell button')[0];
    expect(use.textContent?.trim()).toBe('Use');
    use.click();

    expect(latestLog(component.sheet()?.rollLog ?? [])?.messageKey).toBe('sheet.log.actionHeal');
  });

  it('casts at the row level from the to-hit box', async () => {
    open();
    await seed(boltSheet());

    component.rollSpellHit(emberBolt(), 2);

    expect(component.sheet()?.spellSlots).toMatchObject([{ slotLevel: 2, spent: 1 }]);
  });

  it('asks level and type before casting a spell attack from Actions', async () => {
    open();
    await seed(boltSheet());

    component.rollPrimary(boltRow());

    expect(component.castQuestion()?.level).toBe(1);
    expect(component.sheet()?.rollLog).toHaveLength(0);

    component.chooseCastLevel('2');
    component.confirmCast();

    expect(component.castQuestion()).toBeNull();
    expect(component.sheet()?.spellSlots).toMatchObject([{ slotLevel: 2, spent: 1 }]);
  });

  it('disables Cast on a row whose level has no slot left', async () => {
    open();
    await seed(boltSheet({ spellSlots: [spentAt(1)] }));
    show('spells');

    expect(buttons('.cast-chip').map((button) => button.disabled)).toEqual([true, false]);
    expect(buttons('.spell-table .hit-cell button').map((button) => button.disabled)).toEqual([
      true,
      false,
    ]);
    const lines = buttons('.spell-table .condition-name').map(
      (name) => name.closest('.attack-title')?.textContent ?? '',
    );
    expect(lines.map((line) => line.includes(EN['mobile.noSlots']))).toEqual([true, false]);
  });

  it('lists actions and spells at 0 HP with their buttons disabled', async () => {
    open();
    const sheet = boltSheet();
    const hp = { max: 10, current: 0, temp: 0 };
    await seed({ ...sheet, character: { ...sheet.character, hp } });
    // The tab needs a class that casts, or a spell, to be offered.
    show('actions');
    const actions = buttons('.action-table .roll-box');
    expect(actions.length).toBeGreaterThan(0);
    expect(actions.every((button) => button.disabled)).toBe(true);

    show('spells');
    const spells = buttons('.cast-chip, .spell-table .roll-box, .slot-pip');
    expect(spells.length).toBeGreaterThan(0);
    expect(spells.every((button) => button.disabled)).toBe(true);
  });

  it('spends no Metamagic points when the cast is cancelled', async () => {
    open();
    const bolt = boltRow();
    const quick = {
      ref: 'test/quick',
      name: 'Quickened Spell',
      cost: 2,
      resource: 'test/sorcery',
      description: '',
    };
    const veil = step({ kind: 'apply_effect', concentration: true });
    await seed(
      boltSheet({
        actions: [{ ...bolt, steps: [...bolt.steps, veil], metamagics: [quick] as never }],
        concentration: concentrating('Bless'),
        resources: [
          { ref: 'test/sorcery', name: 'Sorcery Points', spent: 0, maxOverride: 5 } as never,
        ],
      }),
    );

    component.openMetamagicCast(emberBolt(), 1);
    component.castChosenMetamagic();
    expect(component.pendingReplace()).not.toBeNull();
    component.cancelReplace();

    expect(component.sheet()?.resources[0].spent).toBe(0);
    expect(component.sheet()?.rollLog).toHaveLength(0);
  });

  it('shows the picked damage type again after leaving the Spells tab', async () => {
    open();
    const orb = spell({
      ref: 'test/orb',
      name: 'Orb',
      level: 0,
      classRef: 'test/mage',
      damageTypeChoices: ['acid', 'fire'],
    });
    const row = action({
      ref: 'spell:test/orb:test/mage',
      name: text('Orb'),
      source: 'spell',
      ownerKind: 'spell',
      owner: 'test/orb',
    });
    await seed(sheetWith({ spells: [orb], actions: [row] }));
    show('spells');
    component.setDamageType(orb, 'fire');
    show('features');
    show('spells');

    const select = (fixture.nativeElement as HTMLElement).querySelector<HTMLSelectElement>(
      '.spell-table .damage-type-select',
    );
    expect(select?.value).toBe('fire');
  });

});
