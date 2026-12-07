import { TestBed } from '@angular/core/testing';

import type {
  CharacterFeatureChoice,
  CharacterSkill,
  ContentChoice,
  FeatureChoiceDetail,
  FeatureChoiceOption,
  FeatureDetail,
  SpellChoice,
} from '@/models/Character';

import { CharacterCreatorFeatureChoices } from './character-creator-feature-choices';

function option(kind: string, ref: string | null, name: string): FeatureChoiceOption {
  return { kind, ref, name, description: null, text: null };
}

function choice(overrides: Partial<FeatureChoiceDetail> = {}): FeatureChoiceDetail {
  return { key: 'order', kind: 'feature_option', choose: 1, counts: [], options: [], ...overrides };
}

function feature(overrides: Partial<FeatureDetail> = {}): FeatureDetail {
  return {
    ref: 'pack/divine-order',
    name: 'Divine Order',
    description: 'Choose a role.',
    level: 1,
    grantedSpells: [],
    choices: [
      choice({
        options: [
          option('feature_option', 'pack/protector', 'Protector'),
          option('feature_option', 'pack/thaumaturge', 'Thaumaturge'),
        ],
      }),
    ],
    ...overrides,
  };
}

const expertise = feature({
  ref: 'pack/rogue-expertise',
  name: 'Expertise',
  choices: [
    choice({
      key: 'expertise',
      kind: 'skill_expertise',
      choose: 2,
      counts: [
        { level: 1, count: 2 },
        { level: 6, count: 4 },
      ],
    }),
  ],
});

const stealth: CharacterSkill = { skill: 'pack/stealth', proficient: true, expertise: false };

const classSpells: SpellChoice[] = [
  {
    ref: 'pack/detect-magic',
    name: 'Detect Magic',
    level: 1,
    school: 'divination',
    ritual: true,
    concentration: true,
    castingTime: '1 action',
    range: 'Self',
    duration: '10 minutes',
    components: 'V, S',
    description: 'You sense magic nearby.',
  },
  {
    ref: 'pack/find-familiar',
    name: 'Find Familiar',
    level: 1,
    school: 'conjuration',
    ritual: true,
    concentration: false,
    castingTime: '1 hour',
    range: '10 feet',
    duration: 'Instantaneous',
    components: 'V, S, M',
    description: 'You gain a familiar.',
  },
];

interface CreateOptions {
  level?: number;
  choices?: CharacterFeatureChoice[];
  proficientSkills?: CharacterSkill[];
  spells?: SpellChoice[];
  bookSpells?: readonly string[];
  allSpells?: SpellChoice[];
  maxSpellLevel?: number;
  proficiencyBonus?: number;
  skills?: ContentChoice[];
  tools?: ContentChoice[];
  originFeats?: ContentChoice[];
  excludedFeats?: readonly string[];
  invocations?: ContentChoice[];
}

describe('CharacterCreatorFeatureChoices', () => {
  const create = async (features: FeatureDetail[], options: CreateOptions = {}) => {
    await TestBed.configureTestingModule({
      imports: [CharacterCreatorFeatureChoices],
    }).compileComponents();

    const fixture = TestBed.createComponent(CharacterCreatorFeatureChoices);
    fixture.componentRef.setInput('features', features);
    fixture.componentRef.setInput('level', options.level ?? 1);
    fixture.componentRef.setInput('proficiencyBonus', options.proficiencyBonus ?? 2);
    fixture.componentRef.setInput('choices', options.choices ?? []);
    fixture.componentRef.setInput('proficientSkills', options.proficientSkills ?? []);
    fixture.componentRef.setInput('spells', options.spells ?? []);
    fixture.componentRef.setInput('bookSpells', options.bookSpells ?? []);
    fixture.componentRef.setInput('allSpells', options.allSpells ?? []);
    fixture.componentRef.setInput('maxSpellLevel', options.maxSpellLevel ?? 9);
    fixture.componentRef.setInput('skills', options.skills ?? []);
    fixture.componentRef.setInput('tools', options.tools ?? []);
    fixture.componentRef.setInput('originFeats', options.originFeats ?? []);
    fixture.componentRef.setInput('excludedFeats', options.excludedFeats ?? []);
    fixture.componentRef.setInput('invocations', options.invocations ?? []);
    await fixture.whenStable();
    return fixture;
  };

  const textOf = (fixture: Awaited<ReturnType<typeof create>>): string =>
    (fixture.nativeElement as HTMLElement).textContent ?? '';

  const checkboxes = (fixture: Awaited<ReturnType<typeof create>>): HTMLInputElement[] =>
    Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('input[type="checkbox"]'));

  it('renders the named options of a feature choice', async () => {
    const fixture = await create([feature()]);
    const text = textOf(fixture);

    expect(text).toContain('Divine Order');
    expect(text).toContain('Protector');
    expect(text).toContain('Thaumaturge');
    expect(text).toContain('0 of 1 chosen');
  });

  it('keeps the count header in step with the picks', async () => {
    const order = feature();
    const fixture = await create([order]);
    expect(textOf(fixture)).toContain('0 of 1 chosen');

    fixture.componentRef.setInput('choices', [
      {
        feature: 'pack/divine-order',
        choiceKey: 'order',
        pickNo: 1,
        payload: { feature: 'pack/protector' },
      },
    ]);
    await fixture.whenStable();

    expect(textOf(fixture)).toContain('1 of 1 chosen');
    expect(textOf(fixture)).toContain('Chosen');
    expect(textOf(fixture)).toContain('Protector');
  });

  it('opens an option description without picking it', async () => {
    const order = feature({
      choices: [
        choice({
          options: [
            {
              kind: 'feature_option',
              ref: 'pack/protector',
              name: 'Protector',
              description: 'You wear heavy armour.',
              text: null,
            },
            option('feature_option', 'pack/thaumaturge', 'Thaumaturge'),
          ],
        }),
      ],
    });
    const fixture = await create([order]);
    const emitted: CharacterFeatureChoice[][] = [];
    fixture.componentInstance.choicesChanged.subscribe((value) => emitted.push(value));
    const element = fixture.nativeElement as HTMLElement;
    const head = element.querySelector<HTMLButtonElement>('.option-head')!;
    const text = element.querySelector<HTMLParagraphElement>('.option-text')!;

    expect(head.getAttribute('aria-expanded')).toBe('false');
    expect(text.hidden).toBe(true);

    head.click();
    await fixture.whenStable();

    expect(head.getAttribute('aria-expanded')).toBe('true');
    expect(text.hidden).toBe(false);
    expect(text.textContent).toContain('You wear heavy armour.');
    expect(emitted).toEqual([]);
    expect(checkboxes(fixture)[0].checked).toBe(false);
  });

  it('emits the child feature for the chosen order', async () => {
    const order = feature();
    const fixture = await create([order]);
    const emitted: CharacterFeatureChoice[][] = [];
    fixture.componentInstance.choicesChanged.subscribe((value) => emitted.push(value));

    fixture.componentInstance.toggle(order, 'order', 'feature_option', 'pack/protector', true);

    expect(emitted).toEqual([
      [
        {
          feature: 'pack/divine-order',
          choiceKey: 'order',
          pickNo: 1,
          payload: { feature: 'pack/protector' },
        },
      ],
    ]);
  });

  it('emits the same payload when the row control is clicked', async () => {
    const order = feature();
    const fixture = await create([order]);
    const emitted: CharacterFeatureChoice[][] = [];
    fixture.componentInstance.choicesChanged.subscribe((value) => emitted.push(value));

    const [protector] = checkboxes(fixture);
    protector.checked = true;
    protector.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    expect(emitted).toEqual([
      [
        {
          feature: 'pack/divine-order',
          choiceKey: 'order',
          pickNo: 1,
          payload: { feature: 'pack/protector' },
        },
      ],
    ]);
  });

  it('refuses a pick past the count and disables the remaining options', async () => {
    const order = feature();
    const fixture = await create([order], {
      choices: [
        {
          feature: 'pack/divine-order',
          choiceKey: 'order',
          pickNo: 1,
          payload: { feature: 'pack/protector' },
        },
      ],
    });
    let emitted = false;
    fixture.componentInstance.choicesChanged.subscribe(() => (emitted = true));

    fixture.componentInstance.toggle(order, 'order', 'feature_option', 'pack/thaumaturge', true);
    await fixture.whenStable();

    expect(emitted).toBe(false);
    const [protector, thaumaturge] = checkboxes(fixture);
    expect(protector.disabled).toBe(false);
    expect(thaumaturge.disabled).toBe(true);
  });

  it('takes its count from the level row the level has reached', async () => {
    const fixture = await create([expertise]);
    const [expertiseChoice] = expertise.choices!;
    expect(fixture.componentInstance.expected(expertiseChoice)).toBe(2);

    fixture.componentRef.setInput('level', 6);
    await fixture.whenStable();

    expect(fixture.componentInstance.expected(expertiseChoice)).toBe(4);
    expect(textOf(fixture)).toContain('0 of 4 chosen');
  });

  it('offers the proficient skills for an expertise choice', async () => {
    const fixture = await create([expertise], { proficientSkills: [stealth] });
    const emitted: CharacterFeatureChoice[][] = [];
    fixture.componentInstance.choicesChanged.subscribe((value) => emitted.push(value));

    expect(textOf(fixture)).toContain('pack/stealth');
    fixture.componentInstance.toggle(expertise, 'expertise', 'skill', 'pack/stealth', true);

    expect(emitted[0]).toEqual([
      {
        feature: 'pack/rogue-expertise',
        choiceKey: 'expertise',
        pickNo: 1,
        payload: { skill: 'pack/stealth' },
      },
    ]);
  });

  it('offers only proficient skills for an expertise choice', async () => {
    const skills: CharacterSkill[] = [
      { skill: 'pack/stealth', proficient: true, expertise: false },
      { skill: 'pack/arcana', proficient: false, expertise: false },
    ];
    const fixture = await create([expertise], { proficientSkills: skills });

    const text = textOf(fixture);
    expect(text).toContain('pack/stealth');
    expect(text).not.toContain('pack/arcana');
  });

  it('offers the six abilities for an open ability pool', async () => {
    const lineage = feature({
      ref: 'pack/elf-lineage',
      name: 'Elf Lineage',
      choices: [choice({ key: 'ability', kind: 'ability', choose: 1 })],
    });
    const fixture = await create([lineage]);
    const emitted: CharacterFeatureChoice[][] = [];
    fixture.componentInstance.choicesChanged.subscribe((value) => emitted.push(value));

    const text = textOf(fixture);
    for (const ability of ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA']) {
      expect(text).toContain(ability);
    }
    fixture.componentInstance.toggle(lineage, 'ability', 'ability', 'DEX', true);

    expect(emitted[0][0].payload).toEqual({ ability: 'DEX' });
  });

  it('emits a spellbook pick as a spell payload', async () => {
    const spellcasting = feature({
      ref: 'pack/wizard-spellcasting',
      name: 'Spellcasting',
      choices: [
        choice({
          key: 'spellbook',
          kind: 'spellbook',
          choose: 2,
          options: [
            option('spell', 'pack/detect-magic', 'Detect Magic'),
            option('spell', 'pack/find-familiar', 'Find Familiar'),
          ],
        }),
      ],
    });
    const fixture = await create([spellcasting]);
    const emitted: CharacterFeatureChoice[][] = [];
    fixture.componentInstance.choicesChanged.subscribe((value) => emitted.push(value));

    fixture.componentInstance.toggle(spellcasting, 'spellbook', 'spellbook', 'pack/detect-magic', true);

    expect(emitted[0]).toEqual([
      {
        feature: 'pack/wizard-spellcasting',
        choiceKey: 'spellbook',
        pickNo: 1,
        payload: { spell: 'pack/detect-magic' },
      },
    ]);
  });

  it('offers every class list for a cross-class choice', async () => {
    const secrets = feature({
      ref: 'pack/bard-magical-secrets',
      name: 'Magical Secrets',
      choices: [choice({ key: 'secrets', kind: 'spell', pool: 'any_class', choose: 1 })],
    });
    const fixture = await create([secrets], {
      spells: classSpells,
      allSpells: [
        ...classSpells,
        {
          ...classSpells[0],
          ref: 'pack/fireball',
          name: 'Fireball',
          level: 3,
        },
      ],
    });
    const rows = fixture.componentInstance.rows(secrets.choices![0]);

    expect(rows.some((row) => row.ref === 'pack/fireball')).toBe(true);
  });

  it('offers only the book, in the level band a choice names', async () => {
    const mastery = feature({
      ref: 'pack/wizard-spell-mastery',
      name: 'Spell Mastery',
      choices: [
        choice({
          key: 'mastery-1',
          kind: 'spell',
          pool: 'spellbook',
          minSpellLevel: 1,
          maxSpellLevel: 1,
          choose: 1,
        }),
      ],
    });
    const fixture = await create([mastery], {
      spells: classSpells,
      bookSpells: ['pack/find-familiar'],
    });

    const rows = fixture.componentInstance.rows(mastery.choices![0]);

    expect(rows.map((row) => row.ref)).toEqual(['pack/find-familiar']);
  });

  it('offers the class spell pool when a book choice declares no options', async () => {
    const spellcasting = feature({
      ref: 'pack/wizard-spellcasting',
      name: 'Spellcasting',
      choices: [choice({ key: 'spellbook', kind: 'spellbook', choose: 2 })],
    });
    const fixture = await create([spellcasting], { spells: classSpells });
    const emitted: CharacterFeatureChoice[][] = [];
    fixture.componentInstance.choicesChanged.subscribe((value) => emitted.push(value));

    const text = textOf(fixture);
    expect(text).toContain('Detect Magic');
    expect(text).toContain('Level 1');
    fixture.componentInstance.toggle(
      spellcasting,
      'spellbook',
      'spellbook',
      'pack/detect-magic',
      true,
    );

    expect(emitted[0]).toEqual([
      {
        feature: 'pack/wizard-spellcasting',
        choiceKey: 'spellbook',
        pickNo: 1,
        payload: { spell: 'pack/detect-magic' },
      },
    ]);
  });

  it('reads a stored book pick as checked', async () => {
    const spellcasting = feature({
      ref: 'pack/wizard-spellcasting',
      name: 'Spellcasting',
      choices: [choice({ key: 'spellbook', kind: 'spellbook', choose: 2 })],
    });
    const fixture = await create([spellcasting], {
      spells: classSpells,
      choices: [
        {
          feature: 'pack/wizard-spellcasting',
          choiceKey: 'spellbook',
          pickNo: 1,
          payload: { spell: 'pack/detect-magic' },
        },
      ],
    });

    const [detect, familiar] = checkboxes(fixture);
    expect(detect.checked).toBe(true);
    expect(familiar.checked).toBe(false);
  });

  it('emits an Origin feat pick as a feat payload', async () => {
    const versatile = feature({
      ref: 'pack/human-versatile',
      name: 'Versatile',
      choices: [
        choice({
          key: 'origin-feat',
          kind: 'origin_feat',
          options: [
            option('origin_feat', 'pack/alert', 'Alert'),
            option('origin_feat', 'pack/tough', 'Tough'),
          ],
        }),
      ],
    });
    const fixture = await create([versatile]);
    const emitted: CharacterFeatureChoice[][] = [];
    fixture.componentInstance.choicesChanged.subscribe((value) => emitted.push(value));

    fixture.componentInstance.toggle(versatile, 'origin-feat', 'origin_feat', 'pack/tough', true);

    expect(emitted[0][0].payload).toEqual({ feat: 'pack/tough' });
  });

  it('refuses an Origin feat another step already granted', async () => {
    const versatile = feature({
      ref: 'pack/human-versatile',
      name: 'Versatile',
      choices: [
        choice({
          key: 'origin-feat',
          kind: 'origin_feat',
          options: [
            option('origin_feat', 'pack/alert', 'Alert'),
            option('origin_feat', 'pack/tough', 'Tough'),
          ],
        }),
      ],
    });
    const fixture = await create([versatile], { excludedFeats: ['pack/alert'] });
    let emitted = false;
    fixture.componentInstance.choicesChanged.subscribe(() => (emitted = true));

    const [alert, tough] = checkboxes(fixture);
    expect(alert.disabled).toBe(true);
    expect(tough.disabled).toBe(false);
    expect(textOf(fixture)).toContain('Already chosen elsewhere');

    fixture.componentInstance.toggle(versatile, 'origin-feat', 'origin_feat', 'pack/alert', true);
    expect(emitted).toBe(false);
  });

  it('emits a language pick from the species pool', async () => {
    const languages = feature({
      ref: 'pack/species-languages',
      name: 'Languages',
      choices: [
        choice({
          key: 'language',
          kind: 'language',
          options: [
            option('language', 'pack/elvish', 'Elvish'),
            option('language', 'pack/dwarvish', 'Dwarvish'),
          ],
        }),
      ],
    });
    const fixture = await create([languages]);
    const emitted: CharacterFeatureChoice[][] = [];
    fixture.componentInstance.choicesChanged.subscribe((value) => emitted.push(value));

    fixture.componentInstance.toggle(languages, 'language', 'language', 'pack/elvish', true);

    expect(emitted[0][0].payload).toEqual({ language: 'pack/elvish' });
  });

  it('answers an open pool from the installed content', async () => {
    const invocations = feature({
      ref: 'pack/eldritch-invocations',
      name: 'Eldritch Invocations',
      choices: [choice({ key: 'invocation', kind: 'invocation', choose: 1 })],
    });
    const fixture = await create([invocations], {
      invocations: [
        { ref: 'pack/armor-of-shadows', name: 'Armor of Shadows' },
        { ref: 'pack/agonizing-blast', name: 'Agonizing Blast' },
      ],
    });
    const emitted: CharacterFeatureChoice[][] = [];
    fixture.componentInstance.choicesChanged.subscribe((value) => emitted.push(value));

    expect(textOf(fixture)).toContain('Armor of Shadows');
    expect(checkboxes(fixture)).toHaveLength(2);

    fixture.componentInstance.toggle(
      invocations,
      'invocation',
      'invocation',
      'pack/agonizing-blast',
      true,
    );
    expect(emitted[0][0].payload).toEqual({ invocation: 'pack/agonizing-blast' });
  });

  it('shows a metamagic cost and emits its ref', async () => {
    const meta = feature({
      ref: 'pack/sorcerer-metamagic',
      name: 'Metamagic',
      choices: [
        choice({
          key: 'metamagic',
          kind: 'metamagic',
          choose: 1,
          options: [
            {
              kind: 'metamagic',
              ref: 'pack/quickened-spell',
              name: 'Quickened Spell',
              description: 'x',
              text: null,
              cost: 2,
            },
          ],
        }),
      ],
    });
    const fixture = await create([meta]);
    expect(textOf(fixture)).toContain('Quickened Spell');
    expect(textOf(fixture)).toContain('2 points');

    const emitted: CharacterFeatureChoice[][] = [];
    fixture.componentInstance.choicesChanged.subscribe((value) => emitted.push(value));
    fixture.componentInstance.toggle(
      meta,
      'metamagic',
      'metamagic',
      'pack/quickened-spell',
      true,
    );

    expect(emitted[0][0].payload).toEqual({ valueText: 'pack/quickened-spell' });
  });

  it('records the ability bonus a feat choice grants', async () => {
    const feat = feature({
      ref: 'test/ritual-caster',
      name: 'Ritual Caster',
      choices: [
        choice({
          key: 'ability',
          kind: 'ability',
          choose: 1,
          abilityBonus: 1,
        }),
      ],
    });
    const fixture = await create([feat]);
    const emitted: CharacterFeatureChoice[][] = [];
    fixture.componentInstance.choicesChanged.subscribe((value) => emitted.push(value));

    fixture.componentInstance.toggle(feat, 'ability', 'ability', 'INT', true);

    expect(emitted[0][0]).toMatchObject({
      payload: { ability: 'INT' },
      bonus: 1,
    });
  });

  it('counts a proficiency choice with the proficiency bonus', async () => {
    const feat = feature({
      ref: 'test/ritual-caster',
      name: 'Ritual Caster',
      choices: [
        choice({
          key: 'rituals',
          kind: 'spell',
          choose: 1,
          countBasis: 'proficiency',
          ritualOnly: true,
          pool: 'any_class',
        }),
      ],
    });
    const fixture = await create([feat], { level: 5, proficiencyBonus: 3 });

    expect(fixture.componentInstance.expected(feat.choices![0])).toBe(3);
  });

  it('ticks a metamagic option from its checkbox', async () => {    const meta = feature({
      ref: 'pack/sorcerer-metamagic',
      name: 'Metamagic',
      level: 2,
      choices: [
        choice({
          key: 'metamagic',
          kind: 'metamagic',
          choose: 2,
          counts: [{ level: 2, count: 2 }],
          options: [
            {
              kind: 'metamagic',
              ref: 'pack/quickened-spell',
              name: 'Quickened Spell',
              description: 'x',
              text: null,
              cost: 2,
            },
            {
              kind: 'metamagic',
              ref: 'pack/careful-spell',
              name: 'Careful Spell',
              description: 'y',
              text: null,
              cost: 1,
            },
          ],
        }),
      ],
    });
    const fixture = await create([meta], { level: 2 });
    const [box] = checkboxes(fixture);
    expect(box.disabled).toBe(false);

    const emitted: CharacterFeatureChoice[][] = [];
    fixture.componentInstance.choicesChanged.subscribe((value) => emitted.push(value));
    box.click();
    await fixture.whenStable();

    expect(emitted.at(-1)?.[0].payload).toEqual({ valueText: 'pack/quickened-spell' });
  });

  it('keeps an unknown kind read-only instead of inventing a list', async () => {
    const gift = feature({
      ref: 'pack/thread-gift',
      name: 'Gift of the Thread',
      choices: [choice({ key: 'blessing', kind: 'blessing', choose: 1 })],
    });
    const fixture = await create([gift]);

    expect(textOf(fixture)).toContain('This pack leaves the pool open');
    expect(checkboxes(fixture)).toHaveLength(0);
  });

  it('shows a text option without turning it into a pick', async () => {
    const invocation = feature({
      ref: 'pack/eldritch-invocations',
      name: 'Eldritch Invocations',
      choices: [
        choice({
          key: 'invocation',
          kind: 'invocation',
          options: [
            {
              kind: 'invocation',
              ref: null,
              name: '',
              description: null,
              text: 'Armor of Shadows',
            },
          ],
        }),
      ],
    });
    const fixture = await create([invocation]);

    expect(textOf(fixture)).toContain('Armor of Shadows');
    expect(checkboxes(fixture)).toHaveLength(0);
  });

  it('removes a pick when its box is cleared', async () => {
    const tools = feature({
      ref: 'pack/wayfarer',
      name: "Wayfarer's Tools",
      choices: [
        choice({
          key: 'tools',
          kind: 'tool',
          choose: 2,
          options: [
            option('tool', 'pack/thieves-tools', "Thieves' Tools"),
            option('tool', 'pack/herbalism-kit', 'Herbalism Kit'),
          ],
        }),
      ],
    });
    const fixture = await create([tools], {
      choices: [
        {
          feature: 'pack/wayfarer',
          choiceKey: 'tools',
          pickNo: 1,
          payload: { tool: 'pack/thieves-tools' },
        },
        {
          feature: 'pack/wayfarer',
          choiceKey: 'tools',
          pickNo: 2,
          payload: { tool: 'pack/herbalism-kit' },
        },
      ],
    });
    const emitted: CharacterFeatureChoice[][] = [];
    fixture.componentInstance.choicesChanged.subscribe((value) => emitted.push(value));

    fixture.componentInstance.toggle(tools, 'tools', 'tool', 'pack/thieves-tools', false);

    expect(emitted[0]).toEqual([
      {
        feature: 'pack/wayfarer',
        choiceKey: 'tools',
        pickNo: 2,
        payload: { tool: 'pack/herbalism-kit' },
      },
    ]);
  });

  it('numbers a new pick after the ones already stored', async () => {
    const tools = feature({
      ref: 'pack/wayfarer',
      name: "Wayfarer's Tools",
      choices: [
        choice({
          key: 'tools',
          kind: 'tool',
          choose: 2,
          options: [
            option('tool', 'pack/thieves-tools', "Thieves' Tools"),
            option('tool', 'pack/herbalism-kit', 'Herbalism Kit'),
          ],
        }),
      ],
    });
    const fixture = await create([tools], {
      choices: [
        {
          feature: 'pack/wayfarer',
          choiceKey: 'tools',
          pickNo: 1,
          payload: { tool: 'pack/thieves-tools' },
        },
      ],
    });
    const emitted: CharacterFeatureChoice[][] = [];
    fixture.componentInstance.choicesChanged.subscribe((value) => emitted.push(value));

    fixture.componentInstance.toggle(tools, 'tools', 'tool', 'pack/herbalism-kit', true);

    expect(emitted[0].map((pick) => pick.pickNo)).toEqual([1, 2]);
  });

  it('says when there is nothing to choose', async () => {
    const fixture = await create([]);

    expect(textOf(fixture)).toContain('This step has no feature choices.');
  });

  it('leaves out a feature whose content declares no choice', async () => {
    const fixture = await create([feature({ choices: [] })]);

    expect(textOf(fixture)).not.toContain('Divine Order');
  });
});
