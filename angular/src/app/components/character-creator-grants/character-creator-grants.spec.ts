import { TestBed } from '@angular/core/testing';

import type {
  CharacterAsiBonus,
  CharacterGrantPick,
  ClassChoice,
  ClassOptions,
} from '@/models/Character';
import type { ExpectedGrantSlot } from '@/characters/grants';

import { CharacterCreatorGrants } from './character-creator-grants';

const fighter: ClassChoice = {
  ref: 'pack/fighter',
  name: 'Fighter',
  hitDie: 10,
  savingThrows: ['STR', 'CON'],
  skills: [],
  tools: [],
  skillChoice: null,
  toolChoice: null,
  subclasses: [],
  grantSlots: [
    { level: 1, kind: 'fighting_style', opens: 1 },
    { level: 1, kind: 'weapon_mastery', opens: 2 },
    { level: 4, kind: 'asi_or_feat', opens: 1 },
  ],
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
  features: [
    {
      ref: 'pack/fighter-asi',
      name: 'Ability Score Improvement',
      description: 'You gain the Ability Score Improvement feat or another feat.',
      level: 4,
      grantedSpells: [],
      choices: [],
    },
  ],
};

const options: ClassOptions = {
  feats: [
    {
      ref: 'pack/dueling',
      name: 'Dueling',
      category: 'fighting_style',
      prerequisites: [],
    },
    {
      ref: 'pack/alert',
      name: 'Alert',
      category: 'general',
      prerequisites: [{ ability: 'DEX', minScore: 13 }],
    },
    {
      ref: 'pack/ability-score-improvement',
      name: 'Ability Score Improvement',
      description:
        'Increase one ability score of your choice by 2, or increase two ability scores of your choice by 1.',
      category: 'general',
      prerequisites: [],
      minLevel: 4,
      repeatable: true,
    },
    {
      ref: 'pack/tough',
      name: 'Tough',
      category: 'origin',
      prerequisites: [],
    },
  ],
  spells: [],
  weapons: [
    {
      ref: 'pack/longsword',
      name: 'Longsword',
      category: 'martial_melee',
      damageDice: '1d8',
      damageType: 'slashing',
      properties: ['versatile'],
      mastery: 'sap',
    },
    {
      ref: 'pack/shortsword',
      name: 'Shortsword',
      category: 'martial_melee',
      damageDice: '1d6',
      damageType: 'piercing',
      properties: ['finesse'],
      mastery: 'vex',
    },
  ],
};

describe('CharacterCreatorGrants', () => {
  const create = async (
    level: number,
    picks: CharacterGrantPick[] = [],
    asiBonuses: CharacterAsiBonus[] = [],
  ) => {
    await TestBed.configureTestingModule({
      imports: [CharacterCreatorGrants],
    }).compileComponents();

    const fixture = TestBed.createComponent(CharacterCreatorGrants);
    fixture.componentRef.setInput('classChoice', fighter);
    fixture.componentRef.setInput('level', level);
    fixture.componentRef.setInput('options', options);
    fixture.componentRef.setInput('picks', picks);
    fixture.componentRef.setInput('asiBonuses', asiBonuses);
    await fixture.whenStable();
    return fixture;
  };

  const slot = (kind: string, pickNo = 1): ExpectedGrantSlot => {
    const found = fighter.grantSlots.find((entry) => entry.kind === kind);
    return {
      class: fighter.ref,
      className: fighter.name,
      level: found?.level ?? 1,
      kind: kind as ExpectedGrantSlot['kind'],
      pickNo,
    };
  };

  it('renders one row for each pick the level has opened', async () => {
    const fixture = await create(4);
    const slots = fixture.componentInstance.slots();

    expect(slots.map((entry) => `${entry.kind}:${entry.pickNo}`)).toEqual([
      'fighting_style:1',
      'weapon_mastery:1',
      'weapon_mastery:2',
      'asi_or_feat:1',
    ]);

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Class level 4 · pick 1');
    expect(text).toContain('Dueling');
    expect(text).toContain('Longsword');
  });

  it('does not open the level-4 pick at level 1', async () => {
    const fixture = await create(1);

    expect(fixture.componentInstance.slots().some((entry) => entry.kind === 'asi_or_feat')).toBe(
      false,
    );
  });

  it('emits a fighting style feat for its slot', async () => {
    const fixture = await create(1);
    let emitted: CharacterGrantPick[] | undefined;
    fixture.componentInstance.grantsChanged.subscribe(
      (value) => (emitted = value.grantPicks),
    );

    fixture.componentInstance.chooseFeat(slot('fighting_style'), 'pack/dueling');

    expect(emitted).toEqual([
      {
        class: 'pack/fighter',
        level: 1,
        kind: 'fighting_style',
        pickNo: 1,
        feat: 'pack/dueling',
        item: null,
      },
    ]);
  });

  it('emits a weapon for each mastery slot', async () => {
    const fixture = await create(1);
    let emitted: CharacterGrantPick[] | undefined;
    fixture.componentInstance.grantsChanged.subscribe(
      (value) => (emitted = value.grantPicks),
    );

    fixture.componentInstance.chooseWeapon(slot('weapon_mastery', 2), 'pack/shortsword');

    expect(emitted).toEqual([
      {
        class: 'pack/fighter',
        level: 1,
        kind: 'weapon_mastery',
        pickNo: 2,
        feat: null,
        item: 'pack/shortsword',
      },
    ]);
  });

  it('turns the level-4 pick into either an ASI branch or a feat branch', async () => {
    const fixture = await create(4);
    const slot4 = slot('asi_or_feat');
    const emissions: { picks: CharacterGrantPick[]; bonuses: CharacterAsiBonus[] }[] = [];
    fixture.componentInstance.grantsChanged.subscribe((value) =>
      emissions.push({ picks: value.grantPicks, bonuses: value.asiBonuses }),
    );

    fixture.componentInstance.chooseAsiChoice(slot4, '__asi');
    expect(emissions[0].picks[0].feat).toBeNull();
    expect(emissions[0].bonuses).toEqual([]);

    fixture.componentRef.setInput('picks', emissions[0].picks);
    fixture.componentRef.setInput('asiBonuses', emissions[0].bonuses);
    await fixture.whenStable();
    fixture.componentInstance.chooseAsiMode(slot4, 'plus-two');
    expect(emissions[1].bonuses).toEqual([
      { class: 'pack/fighter', level: 4, pickNo: 1, ability: 'STR', bonus: 2 },
    ]);

    fixture.componentRef.setInput('asiBonuses', emissions[1].bonuses);
    await fixture.whenStable();
    fixture.componentInstance.chooseAsiMode(slot4, 'two-ones');
    expect(emissions[2].bonuses).toEqual([
      { class: 'pack/fighter', level: 4, pickNo: 1, ability: 'STR', bonus: 1 },
      { class: 'pack/fighter', level: 4, pickNo: 1, ability: 'DEX', bonus: 1 },
    ]);

    fixture.componentInstance.chooseAsiChoice(slot4, 'pack/alert');
    expect(emissions[3].picks[0].feat).toBe('pack/alert');
    expect(emissions[3].bonuses).toEqual([]);
  });

  it('changes one bonus without disturbing the other', async () => {
    const bonuses: CharacterAsiBonus[] = [
      { class: 'pack/fighter', level: 4, pickNo: 1, ability: 'STR', bonus: 1 },
      { class: 'pack/fighter', level: 4, pickNo: 1, ability: 'DEX', bonus: 1 },
    ];
    const picks: CharacterGrantPick[] = [
      {
        class: 'pack/fighter',
        level: 4,
        kind: 'asi_or_feat',
        pickNo: 1,
        feat: null,
        item: null,
      },
    ];
    const fixture = await create(4, picks, bonuses);
    let emitted: CharacterAsiBonus[] | undefined;
    fixture.componentInstance.grantsChanged.subscribe(
      (value) => (emitted = value.asiBonuses),
    );

    fixture.componentInstance.setAsiAbility(slot('asi_or_feat'), 1, 'CON');

    expect(emitted).toEqual([
      { class: 'pack/fighter', level: 4, pickNo: 1, ability: 'STR', bonus: 1 },
      { class: 'pack/fighter', level: 4, pickNo: 1, ability: 'CON', bonus: 1 },
    ]);
  });

  it('offers the improvement once, as the app option, not as a feat', async () => {
    const fixture = await create(4);
    const component = fixture.componentInstance;

    // The pack's own ASI feat is the branch, so it is not also a feat choice.
    expect(component.kindFeats('asi_or_feat').map((feat) => feat.name)).toEqual([
      'Alert',
      'Tough',
    ]);
    expect(component.asiFeatRef()).toBe('pack/ability-score-improvement');

    const asiSelect = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('select'),
    ).find((select) =>
      (select.options[0]?.textContent ?? '').includes('Ability Score Improvement'),
    );
    if (asiSelect === undefined) throw new Error('the ASI picker is not rendered');
    expect(Array.from(asiSelect.options).map((option) => option.textContent?.trim())).toEqual([
      'Choose an Ability Score Improvement or a feat',
      'Ability Score Improvement',
      'Alert',
      'Tough',
    ]);
  });

  it('turns the selected ASI feat into the ASI branch, not a feat pick', async () => {
    const fixture = await create(4);
    const component = fixture.componentInstance;
    const row = component.rows().find((entry) => entry.slot.kind === 'asi_or_feat');
    if (row === undefined) throw new Error('the ASI row is not rendered');

    let emitted: CharacterGrantPick[] | undefined;
    component.grantsChanged.subscribe((value) => (emitted = value.grantPicks));
    component.chooseAsiChoice(row.slot, 'pack/ability-score-improvement');

    expect(emitted?.[0].feat).toBeNull();
  });

  it('treats a stored ASI feat as the ASI branch, not a feat choice', async () => {
    const picks: CharacterGrantPick[] = [
      {
        class: 'pack/fighter',
        level: 4,
        kind: 'asi_or_feat',
        pickNo: 1,
        feat: 'pack/ability-score-improvement',
        item: null,
      },
    ];
    const fixture = await create(4, picks);
    const component = fixture.componentInstance;
    const row = component.rows().find((entry) => entry.slot.kind === 'asi_or_feat');
    if (row === undefined) throw new Error('the ASI row is not rendered');
    // The stored feat reads back as the app's own ASI option, so the picker
    // shows one improvement rather than a feat that happens to mean one.
    expect(component.asiChoice(row)).toBe('__asi');
    expect(component.isAsiBranch(row)).toBe(true);
  });

  it('explains the chosen feat behind a small button', async () => {
    const picks: CharacterGrantPick[] = [
      {
        class: 'pack/fighter',
        level: 4,
        kind: 'asi_or_feat',
        pickNo: 1,
        feat: 'pack/ability-score-improvement',
        item: null,
      },
    ];
    const fixture = await create(4, picks);
    const element = fixture.nativeElement as HTMLElement;
    const button = element.querySelector<HTMLButtonElement>('.info-button');
    if (button === null) throw new Error('the feat explainer is not rendered');

    button.click();
    fixture.detectChanges();

    const panel = element.querySelector('.info-popover');
    expect(panel?.textContent).toContain('Ability Score Improvement');
    expect(panel?.textContent).toContain('Increase one ability score');
  });
});
