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
  preparedCounts: [{ level: 1, maxPrepared: 4 }],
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
  {
    ref: 'pack/word-of-light',
    name: 'Word of Light',
    level: 0,
    concentration: false,
    ritual: false,
    components: 'V',
    description: 'Word of Light text.',
  },
  {
    ref: 'pack/light',
    name: 'Light',
    level: 0,
    concentration: false,
    ritual: false,
    components: 'V, M',
    description: 'Light text.',
  },
  {
    ref: 'pack/guiding-bolt',
    name: 'Guiding Bolt',
    level: 1,
    concentration: true,
    ritual: true,
    components: 'V, S',
    description: 'A guiding flash.\n\nAt Higher Levels. The damage grows.',
  },
  {
    ref: 'pack/prayer-of-healing',
    name: 'Prayer of Healing',
    level: 2,
    concentration: false,
    ritual: true,
    components: 'V',
    description: 'Prayer of Healing text.',
  },
  {
    ref: 'pack/fireball',
    name: 'Fireball',
    level: 3,
    concentration: false,
    ritual: false,
    components: 'V, S, M',
    description: 'Fireball text.',
  },
].map((entry) => ({
  ...entry,
  school: 'evocation' as const,
  castingTime: '1 action',
  range: '60 feet',
  duration: 'Instantaneous',
  dealsDamage: false,
  attackRoll: false,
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
  preparedCounts: [{ level: 1, maxPrepared: 2 }],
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

const wizard: ClassChoice = {
  ...starPriest,
  ref: 'pack/wizard',
  name: 'Wizard',
  features: [
    {
      ref: 'pack/wizard-spellcasting',
      name: 'Spellcasting',
      description: '',
      level: 1,
      grantedSpells: [],
      choices: [
        {
          key: 'spellbook',
          kind: 'spellbook',
          choose: 6,
          counts: [{ level: 1, count: 6 }],
          options: [],
        },
      ],
    },
  ],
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
    expect(text).toContain('0 of 4');
    expect(text).toContain('Guiding Bolt');
    expect(text).not.toContain('Fireball');
    expect(text).toContain('Level 1: 4 slots');
    expect(text).toContain('Level 2: 2 slots');
  });

  it('gives each spell level its own title and keeps the tags in one order', async () => {
    const fixture = await create();
    const element = fixture.nativeElement as HTMLElement;

    expect(
      Array.from(element.querySelectorAll('.spell-level-title')).map((title) =>
        (title.textContent ?? '').trim(),
      ),
    ).toEqual(['Level 1', 'Level 2']);

    const rows = Array.from(element.querySelectorAll('.spell-row'));
    expect(rows).toHaveLength(4);
    const guidingBolt = rows.find((row) => row.textContent?.includes('Guiding Bolt'));
    expect(
      Array.from(guidingBolt?.querySelectorAll('.spell-tag') ?? []).map((tag) =>
        (tag.textContent ?? '').trim(),
      ),
    ).toEqual(['Concentration', 'Ritual', 'V, S']);
  });

  it('reveals one description at a time and keeps it out of the DOM until asked', async () => {
    const fixture = await create();
    const element = fixture.nativeElement as HTMLElement;
    const heads = (): HTMLButtonElement[] =>
      Array.from(element.querySelectorAll<HTMLButtonElement>('.spell-head'));
    const texts = (): HTMLElement[] =>
      Array.from(element.querySelectorAll<HTMLElement>('.spell-text'));

    expect(heads().map((head) => head.getAttribute('aria-expanded'))).toEqual([
      'false',
      'false',
      'false',
      'false',
    ]);
    expect(texts()).toHaveLength(0);
    expect(element.textContent).not.toContain('Word of Light text.');

    heads()[0].click();
    await fixture.whenStable();
    expect(heads()[0].getAttribute('aria-expanded')).toBe('true');
    expect(texts()).toHaveLength(1);
    expect(texts()[0].textContent).toContain('Word of Light text.');

    heads()[2].click();
    await fixture.whenStable();
    expect(heads()[0].getAttribute('aria-expanded')).toBe('false');
    expect(texts()).toHaveLength(1);
    expect(texts()[0].textContent).toContain('A guiding flash.');
    expect(texts()[0].querySelectorAll('.prose-section')).toHaveLength(2);
    expect(texts()[0].querySelector('.prose-label')?.textContent).toContain(
      'At Higher Levels',
    );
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

    const boxes = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLInputElement>(
        '.checklist input',
      ),
    );
    expect(boxes[0].disabled).toBe(false);
    expect(boxes[1].disabled).toBe(true);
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
      { spell: 'pack/guiding-bolt', class: 'pack/star-priest', prepared: true, inSpellbook: false },
    ]);
    expect(emissions[1]).toEqual([
      { spell: 'pack/guiding-bolt', class: 'pack/other', prepared: true, inSpellbook: true },
    ]);
  });

  it('refuses a prepared spell past the class total', async () => {
    const prepared: CharacterSpell[] = Array.from({ length: 4 }, (_, index) => ({
      spell: `pack/spell-${index}`,
      class: 'pack/star-priest',
      prepared: true, inSpellbook: true,
    }));
    const fixture = await create([], prepared);
    let emitted = false;
    fixture.componentInstance.spellsChanged.subscribe(() => (emitted = true));

    fixture.componentInstance.toggleSpell('pack/guiding-bolt', true);

    expect(emitted).toBe(false);
    expect(fixture.componentInstance.warning()).toContain('at most 4 spells');

    const boxes = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLInputElement>(
        '.checklist input',
      ),
    );
    expect(boxes[2].disabled).toBe(true);
    expect(boxes[3].disabled).toBe(true);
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

  it('shows one group for a class without a spellbook', async () => {
    const fixture = await create();
    await fixture.whenStable();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Prepared spells');
    expect(text).not.toContain('Spellbook');
  });

  it('separates the book from the prepared list for a book class', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('classChoice', wizard);
    fixture.componentRef.setInput('bookSpells', ['pack/guiding-bolt']);
    await fixture.whenStable();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Spellbook');
    expect(text).toContain('chosen on the class step');
    expect(text).toContain('Prepared spells');
  });

  it('refuses a prepared spell the book does not hold', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('classChoice', wizard);
    fixture.componentRef.setInput('bookSpells', ['pack/guiding-bolt']);
    await fixture.whenStable();
    let emitted = false;
    fixture.componentInstance.spellsChanged.subscribe(() => (emitted = true));

    fixture.componentInstance.toggleSpell('pack/prayer-of-healing', true);

    expect(emitted).toBe(false);
    expect(fixture.componentInstance.warning()).toContain('not in the Wizard spellbook');
  });

  it('prepares a book spell and writes the flag only there', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('classChoice', wizard);
    fixture.componentRef.setInput('bookSpells', [
      'pack/guiding-bolt',
      'pack/prayer-of-healing',
    ]);
    await fixture.whenStable();
    const emissions: CharacterSpell[][] = [];
    fixture.componentInstance.spellsChanged.subscribe((value) =>
      emissions.push(value.spells),
    );

    fixture.componentInstance.toggleSpell('pack/guiding-bolt', true);
    fixture.componentInstance.toggleSpell('pack/prayer-of-healing', true);

    expect(emissions[0]).toEqual([
      {
        spell: 'pack/guiding-bolt',
        class: 'pack/wizard',
        prepared: true,
        inSpellbook: true,
      },
    ]);
  });

  it('lists a book spell that is not prepared', async () => {
    const fixture = await create([], []);
    fixture.componentRef.setInput('classChoice', wizard);
    fixture.componentRef.setInput('bookSpells', [
      'pack/guiding-bolt',
      'pack/prayer-of-healing',
    ]);
    await fixture.whenStable();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('2 chosen on the class step');
    expect(text).toContain('0 of 4');
  });
});


