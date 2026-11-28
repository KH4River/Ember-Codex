import { TestBed } from '@angular/core/testing';

import type {
  CharacterCantrip,
  CharacterSpell,
  ClassChoice,
  ClassOptions,
  SubclassChoice,
} from '@/models/Character';

import { CharacterCreatorSpells } from './character-creator-spells';

const starPriest: ClassChoice = {
  ref: 'pack/star-priest',
  name: 'Star Priest',
  hitDie: 8,
  savingThrows: ['CON', 'WIS'],
  skills: [],
  tools: [],
  skillChoice: null,
  toolChoice: null,
  subclasses: [],
  grantSlots: [],
  cantripCounts: [{ level: 1, count: 3 }],
  preparedCounts: [{ level: 1, spellLevel: 1, maxPrepared: 4 }],
  spellSlots: [
    { level: 1, slotLevel: 1, count: 4 },
    { level: 1, slotLevel: 2, count: 2 },
  ],
  slotRecovery: 'long_rest',
  masteryCategories: [],
  armourTypes: [],
  multiclassPrereqs: [],
  spellcastingAbility: 'WIS',
  castingProgression: 'full',
  weaponCategories: [],
  features: [],
};

const spells = [
  { ref: 'pack/word-of-light', name: 'Word of Light', level: 0 },
  { ref: 'pack/light', name: 'Light', level: 0 },
  { ref: 'pack/guiding-bolt', name: 'Guiding Bolt', level: 1 },
  { ref: 'pack/prayer-of-healing', name: 'Prayer of Healing', level: 2 },
  { ref: 'pack/fireball', name: 'Fireball', level: 3 },
].map((entry) => ({
  ...entry,
  school: 'evocation' as const,
  ritual: false,
  concentration: false,
  castingTime: '1 action',
  range: '60 feet',
  duration: 'Instantaneous',
}));

const options: ClassOptions = { feats: [], spells, weapons: [] };

const spellblade: SubclassChoice = {
  ref: 'pack/spellblade',
  name: 'Spellblade',
  unlockLevel: 1,
  skills: [],
  tools: [],
  grantedSpells: [],
  spellcastingAbility: 'INT',
  cantripCounts: [{ level: 1, count: 2 }],
  preparedCounts: [{ level: 1, spellLevel: 1, maxPrepared: 2 }],
  spellSlots: [{ level: 1, slotLevel: 1, count: 2 }],
  spells: [],
};

const nonCaster: ClassChoice = {
  ...starPriest,
  cantripCounts: [],
  preparedCounts: [],
  spellSlots: [],
  spellcastingAbility: null,
  castingProgression: 'none',
  weaponCategories: [],
  features: [],
};

describe('CharacterCreatorSpells', () => {
  const create = async (
    cantrips: CharacterCantrip[] = [],
    prepared: CharacterSpell[] = [],
  ) => {
    await TestBed.configureTestingModule({
      imports: [CharacterCreatorSpells],
    }).compileComponents();

    const fixture = TestBed.createComponent(CharacterCreatorSpells);
    fixture.componentRef.setInput('classChoice', starPriest);
    fixture.componentRef.setInput('level', 1);
    fixture.componentRef.setInput('options', options);
    fixture.componentRef.setInput('castingModifier', 2);
    fixture.componentRef.setInput('spells', prepared);
    fixture.componentRef.setInput('cantrips', cantrips);
    await fixture.whenStable();
    return fixture;
  };

  it('shows the caps, the class list and the slots', async () => {
    const fixture = await create();
    await fixture.whenStable();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('0 of 3');
    expect(text).toContain('0 of 6');
    expect(text).toContain('Guiding Bolt');
    expect(text).not.toContain('Fireball');
    expect(text).toContain('Level 1: 4 slots');
    expect(text).toContain('Level 2: 2 slots');
  });

  it('adds and removes a cantrip', async () => {
    const fixture = await create();
    const emissions: CharacterCantrip[][] = [];
    fixture.componentInstance.spellsChanged.subscribe((value) =>
      emissions.push(value.cantrips),
    );

    fixture.componentInstance.toggleCantrip('pack/word-of-light', true);
    fixture.componentInstance.toggleCantrip('pack/word-of-light', false);

    expect(emissions).toEqual([
      [{ spell: 'pack/word-of-light', class: 'pack/star-priest' }],
      [],
    ]);
  });

  it('refuses a cantrip past the class allowance', async () => {
    const fixture = await create([
      { spell: 'pack/word-of-light', class: 'pack/star-priest' },
      { spell: 'pack/word-of-light', class: 'pack/star-priest' },
      { spell: 'pack/word-of-light', class: 'pack/star-priest' },
    ]);
    let emitted = false;
    fixture.componentInstance.spellsChanged.subscribe(() => (emitted = true));

    fixture.componentInstance.toggleCantrip('pack/light', true);
    await fixture.whenStable();

    expect(emitted).toBe(false);
    expect(fixture.componentInstance.warning()).toContain('at most 3 cantrips');
  });

  it('adds and removes a prepared spell, keeping another class untouched', async () => {
    const fixture = await create([], [
      { spell: 'pack/guiding-bolt', class: 'pack/other', prepared: true, inSpellbook: true },
    ]);
    const emissions: CharacterSpell[][] = [];
    fixture.componentInstance.spellsChanged.subscribe((value) =>
      emissions.push(value.spells),
    );

    fixture.componentInstance.toggleSpell('pack/guiding-bolt', true);
    fixture.componentInstance.toggleSpell('pack/guiding-bolt', false);

    expect(emissions[0]).toEqual([
      { spell: 'pack/guiding-bolt', class: 'pack/other', prepared: true, inSpellbook: true },
      { spell: 'pack/guiding-bolt', class: 'pack/star-priest', prepared: true, inSpellbook: true },
    ]);
    expect(emissions[1]).toEqual([
      { spell: 'pack/guiding-bolt', class: 'pack/other', prepared: true, inSpellbook: true },
    ]);
  });

  it('refuses a prepared spell past the casting-modifier total', async () => {
    const prepared: CharacterSpell[] = Array.from({ length: 6 }, (_, index) => ({
      spell: `pack/spell-${index}`,
      class: 'pack/star-priest',
      prepared: true, inSpellbook: true,
    }));
    const fixture = await create([], prepared);
    let emitted = false;
    fixture.componentInstance.spellsChanged.subscribe(() => (emitted = true));

    fixture.componentInstance.toggleSpell('pack/guiding-bolt', true);

    expect(emitted).toBe(false);
    expect(fixture.componentInstance.warning()).toContain('at most 6 spells');
  });

  it('says when a class casts no spells', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('classChoice', nonCaster);
    await fixture.whenStable();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('casts no spells at level 1');
  });

  it('lists a subclass-granted spell when the class has no slots', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('classChoice', nonCaster);
    fixture.componentRef.setInput('subclass', {
      ...spellblade,
      grantedSpells: [
        { spell: 'pack/shield', name: 'Shield', grantLevel: null, replaceable: false },
      ],
    });
    await fixture.whenStable();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Granted spells');
    expect(text).toContain('Shield');
    expect(text).not.toContain('casts no spells');
  });

  it('takes its caps and slots from a casting subclass', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('classChoice', nonCaster);
    fixture.componentRef.setInput('subclass', spellblade);
    await fixture.whenStable();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('0 of 2');
    expect(text).toContain('Guiding Bolt');
    expect(text).toContain('Level 1: 2 slots');
  });
});
