import { describe, expect, it } from 'vitest';

import type {
  Character,
  CharacterFeatureChoice,
  ClassChoice,
  FeatureChoiceDetail,
  FeatureDetail,
  SpellChoice,
} from '../models/Character';
import { emptyCharacter } from './emptyCharacter';
import { featureChoiceProblems } from './featureChoices';
import { classTextFor, emptyContent, featureScopes, type CreationContext } from './creationSources';
import {
  addClass,
  removeClass,
  setBackground,
  setClass,
  setClassLevel,
  setFeatureChoices,
  setGrants,
  setPortrait,
  setOriginFeats,
  setSubclass,
  type CreationEdit,
} from './creationChanges';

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

const wizard: ClassChoice = {
  ...fighter,
  ref: 'test/wizard',
  name: 'Wizard',
  hitDie: 6,
  cantripCounts: [{ level: 1, count: 3 }],
  preparedCounts: [{ level: 1, maxPrepared: 4 }],
  spellSlots: [{ level: 1, slotLevel: 1, count: 2 }],
  spellcastingAbility: 'INT',
  castingProgression: 'full',
};

const rogue: ClassChoice = { ...fighter, ref: 'test/rogue', name: 'Rogue' };

function choiceOf(key: string, kind: string): FeatureChoiceDetail {
  return { key, kind, choose: 1, counts: [], options: [] };
}

function feature(ref: string, choices: FeatureChoiceDetail[], level = 1): FeatureDetail {
  return { ref, name: ref, description: '', level, grantedSpells: [], choices };
}

const skillful: ClassChoice = {
  ...fighter,
  features: [feature('test/skillful', [choiceOf('skill', 'skill')])],
};

const arcanaPick: CharacterFeatureChoice = {
  feature: 'test/skillful',
  choiceKey: 'skill',
  pickNo: 1,
  payload: { skill: 'test/arcana' },
};

function context(classes: ClassChoice[], change: Partial<CreationContext> = {}): CreationContext {
  return {
    classes,
    content: emptyContent(),
    classOptions: {},
    speciesDetail: null,
    isNew: true,
    ...change,
  };
}

function character(change: Partial<Character> = {}): Character {
  return { ...emptyCharacter('u'), ...change };
}

function of(...classes: ClassChoice[]): Character {
  return character({
    classes: classes.map((entry) => ({ class: entry.ref, level: 1, subclass: null })),
  });
}

function run(start: Character, sources: CreationContext, ...edits: CreationEdit[]): Character {
  return edits.reduce((next, edit) => edit(next, sources), start);
}

function warnings(next: Character, sources: CreationContext): string[] {
  return featureChoiceProblems(next, featureScopes(sources, next)).warnings;
}

function spellChoice(ref: string, level: number): SpellChoice {
  return {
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
  };
}

describe('feature picks', () => {
  it('writes a pick into the skill rows', () => {
    const next = run(of(skillful), context([skillful]), setFeatureChoices([arcanaPick]));
    expect(next.skills).toContainEqual({
      skill: 'test/arcana',
      proficient: true,
      expertise: false,
    });
  });

  it('drops a pick and its skill when the class goes', () => {
    const sources = context([skillful, rogue]);
    const next = run(
      of(skillful),
      sources,
      setFeatureChoices([arcanaPick]),
      setClass(0, rogue.ref)
    );
    expect(next.featureChoices).toEqual([]);
    expect(next.skills.map((entry) => entry.skill)).not.toContain('test/arcana');
    expect(warnings(next, sources)).toEqual([]);
  });

  it('keeps a legal pick through a level change', () => {
    const next = run(
      of(skillful),
      context([skillful]),
      setFeatureChoices([arcanaPick]),
      setClassLevel(0, 2)
    );
    expect(next.featureChoices).toEqual([arcanaPick]);
    expect(next.skills.map((entry) => entry.skill)).toContain('test/arcana');
  });

  it('raises expertise from a pick and lowers it again', () => {
    const expert = {
      ...fighter,
      features: [feature('test/expertise', [choiceOf('expertise', 'skill_expertise')])],
    };
    const start = {
      ...of(expert),
      skills: [{ skill: 'test/stealth', proficient: true, expertise: false }],
    };
    const pick = {
      feature: 'test/expertise',
      choiceKey: 'expertise',
      pickNo: 1,
      payload: { skill: 'test/stealth' },
    };
    const raised = run(start, context([expert]), setFeatureChoices([pick]));
    expect(raised.skills[0].expertise).toBe(true);
  });

  const child = feature('test/thaumaturge', [choiceOf('cantrip', 'spell')]);
  const divineOrder: FeatureDetail = {
    ...feature('test/divine-order', [
      {
        ...choiceOf('order', 'feature_option'),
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
    ]),
    options: [child],
  };
  const cleric = { ...fighter, ref: 'test/cleric', name: 'Cleric', features: [divineOrder] };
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

  it('opens the choices of the child feature an option names', () => {
    const sources = context([cleric]);
    const next = run(of(cleric), sources, setFeatureChoices([orderPick]));
    expect(warnings(next, sources)).toContainEqual(
      expect.stringContaining('the choice "cantrip" on test/thaumaturge needs 1 pick(s)')
    );
  });

  it('projects a spell pick into the cantrips and takes it back', () => {
    const sources = context([cleric], {
      classOptions: {
        'test/cleric': { feats: [], weapons: [], spells: [spellChoice('test/sacred-flame', 0)] },
      },
    });
    const picked = run(of(cleric), sources, setFeatureChoices([orderPick, cantripPick]));
    expect(picked.cantrips).toEqual([
      { spell: 'test/sacred-flame', class: 'test/cleric', granted: true },
    ]);
    expect(run(picked, sources, setFeatureChoices([orderPick])).cantrips).toEqual([]);
  });

  it('does not offer a class feature above the class level', () => {
    const late = { ...fighter, features: [feature('test/capstone', [], 18)] };
    const entry = { class: late.ref, level: 1, subclass: null };
    expect(classTextFor(context([late]), entry)).toEqual([]);
  });

  it('counts a species pick by a proficiency bonus of 2 with no class', () => {
    const species = {
      ref: 'test/human',
      name: 'Human',
      features: [{ ...feature('test/trait', [choiceOf('skill', 'skill')]), level: null }],
      variants: [],
    } as unknown as CreationContext['speciesDetail'];
    const scopes = featureScopes(
      context([], { speciesDetail: species }),
      character({ species: 'test/human' })
    );
    expect(scopes.map((scope) => scope.proficiencyBonus)).toEqual([2]);
  });
});

describe('what a replaced pick gave', () => {
  const versatile: ClassChoice = {
    ...fighter,
    features: [
      feature('test/versatile', [
        choiceOf('feat', 'origin_feat'),
        choiceOf('language', 'language'),
        choiceOf('tool', 'tool'),
        choiceOf('invocation', 'invocation'),
      ]),
    ],
  };
  const pick = (choiceKey: string, payload: CharacterFeatureChoice['payload']) => ({
    feature: 'test/versatile',
    choiceKey,
    pickNo: 1,
    payload,
  });

  it('takes back the feat, language, tool and invocation', () => {
    const next = run(
      of(versatile),
      context([versatile]),
      setFeatureChoices([
        pick('feat', { feat: 'test/tough' }),
        pick('language', { language: 'test/elvish' }),
        pick('tool', { tool: 'test/lute' }),
        pick('invocation', { invocation: 'test/blast' }),
      ]),
      setFeatureChoices([
        pick('feat', { feat: 'test/alert' }),
        pick('language', { language: 'test/dwarvish' }),
        pick('tool', { tool: 'test/flute' }),
        pick('invocation', { invocation: 'test/sight' }),
      ])
    );
    expect(next.originFeats).toEqual([{ feat: 'test/alert', origin: 'species' }]);
    expect(next.languages).toEqual([{ language: 'test/dwarvish' }]);
    expect(next.tools.map((entry) => entry.tool)).toEqual(['test/flute']);
    expect(next.invocations).toEqual(['test/sight']);
  });

  it('takes back a skill only the pick gave', () => {
    const next = run(
      of(skillful),
      context([skillful]),
      setFeatureChoices([arcanaPick]),
      setFeatureChoices([])
    );
    expect(next.skills).toEqual([]);
  });

  it('keeps a skill the class grants anyway', () => {
    const granting: ClassChoice = {
      ...skillful,
      skills: [{ ref: 'test/arcana', name: 'Arcana' }],
    };
    const next = run(
      of(granting),
      context([granting]),
      setFeatureChoices([arcanaPick]),
      setFeatureChoices([])
    );
    expect(next.skills.map((entry) => entry.skill)).toEqual(['test/arcana']);
  });

  it('takes the picks of a replaced feat with it', () => {
    const content = {
      ...emptyContent(),
      feats: [
        {
          ref: 'test/skilled',
          name: 'Skilled',
          description: '',
          choices: [choiceOf('skill', 'skill')],
        },
      ],
    } as CreationContext['content'];
    const own = {
      feature: 'test/skilled',
      choiceKey: 'skill',
      pickNo: 1,
      payload: { skill: 'test/history' },
    };
    const featPick = pick('feat', { feat: 'test/skilled' });
    const next = run(
      of(versatile),
      context([versatile], { content }),
      setFeatureChoices([featPick]),
      setFeatureChoices([featPick, own]),
      setFeatureChoices([pick('feat', { feat: 'test/alert' }), own])
    );
    expect(next.featureChoices).toEqual([pick('feat', { feat: 'test/alert' })]);
    expect(next.skills).toEqual([]);
  });
});

describe('what a gone pick did not give', () => {
  const expert: ClassChoice = {
    ...fighter,
    features: [feature('test/expertise', [choiceOf('expertise', 'skill_expertise')])],
  };
  const expertise = (skill: string): CharacterFeatureChoice => ({
    feature: 'test/expertise',
    choiceKey: 'expertise',
    pickNo: 1,
    payload: { skill },
  });
  const start = {
    ...of(expert),
    skills: [
      { skill: 'test/stealth', proficient: true, expertise: false },
      { skill: 'test/perception', proficient: true, expertise: false },
    ],
  };

  it('keeps the skill when its Expertise pick moves elsewhere or goes', () => {
    const moved = run(
      start,
      context([expert]),
      setFeatureChoices([expertise('test/stealth')]),
      setFeatureChoices([expertise('test/perception')])
    );
    expect(moved.skills).toEqual([
      { skill: 'test/stealth', proficient: true, expertise: false },
      { skill: 'test/perception', proficient: true, expertise: true },
    ]);
    const cleared = run(moved, context([expert]), setFeatureChoices([]));
    expect(cleared.skills).toEqual(start.skills);
  });

  it('keeps a feat’s own picks while something else still holds the feat', () => {
    const chooser: ClassChoice = {
      ...fighter,
      features: [feature('test/versatile', [choiceOf('feat', 'origin_feat')])],
    };
    const own: CharacterFeatureChoice = {
      feature: 'test/skilled',
      choiceKey: 'skill',
      pickNo: 1,
      payload: { skill: 'test/history' },
    };
    const featPick = (feat: string): CharacterFeatureChoice => ({
      feature: 'test/versatile',
      choiceKey: 'feat',
      pickNo: 1,
      payload: { feat },
    });
    const boon = {
      ...of(chooser),
      epicBoons: [{ feat: 'test/skilled' }],
    } as unknown as Character;
    const next = run(
      boon,
      context([chooser]),
      setFeatureChoices([featPick('test/skilled'), own]),
      setFeatureChoices([featPick('test/alert'), own])
    );
    expect(next.featureChoices).toContainEqual(own);
  });
});

describe('removing a class', () => {
  it('takes the removed class’s spells with it', () => {
    const start = {
      ...of(fighter, wizard),
      spells: [{ spell: 'test/shield', class: wizard.ref, prepared: true, inSpellbook: true }],
      cantrips: [{ spell: 'test/light', class: wizard.ref }],
    };
    const next = run(start, context([fighter, wizard]), removeClass(1));
    expect(next.spells).toEqual([]);
    expect(next.cantrips).toEqual([]);
  });
});

describe('experience follows the level picked while building', () => {
  it('moves the total to the minimum of the new level under XP levelling', () => {
    const start = { ...of(fighter), experiencePoints: 0 };
    const next = run(start, context([fighter]), setClassLevel(0, 3));
    expect(next.experiencePoints).toBe(900);
  });

  it('leaves milestone levelling without a total', () => {
    const start = { ...of(fighter), experiencePoints: null };
    const next = run(start, context([fighter]), setClassLevel(0, 3));
    expect(next.experiencePoints).toBeNull();
  });

  it('follows a class that is added and removed', () => {
    const sources = context([fighter, wizard]);
    const added = run({ ...of(fighter), experiencePoints: 0 }, sources, addClass());
    expect(added.experiencePoints).toBe(300);
    expect(run(added, sources, removeClass(1)).experiencePoints).toBe(0);
  });
});

describe('background', () => {
  const content = {
    ...emptyContent(),
    backgrounds: [
      {
        ref: 'test/soldier',
        features: [feature('test/drill', [choiceOf('skill', 'skill')])],
        skills: [],
        tools: [],
        toolChoice: null,
      },
      { ref: 'test/sage', features: [], skills: [], tools: [], toolChoice: null },
    ],
  } as unknown as CreationContext['content'];
  const sources = context([fighter], { content });

  it('keeps the species Origin feat when the background feat changes', () => {
    const start = character({ originFeats: [{ feat: 'pack/tough', origin: 'species' }] });
    const next = run(
      start,
      sources,
      setOriginFeats([{ feat: 'pack/alert', origin: 'background' }])
    );
    expect(next.originFeats).toEqual([
      { feat: 'pack/tough', origin: 'species' },
      { feat: 'pack/alert', origin: 'background' },
    ]);
  });

  it('keeps the species Origin feat through a background change', () => {
    const start = character({
      background: 'test/soldier',
      originFeats: [
        { feat: 'test/tough', origin: 'species' },
        { feat: 'test/savage', origin: 'background' },
      ],
    });
    const next = run(start, sources, setBackground('test/sage'));
    expect(next.originFeats).toEqual([{ feat: 'test/tough', origin: 'species' }]);
  });

  it('drops the old background’s picks with it', () => {
    const drill = {
      feature: 'test/drill',
      choiceKey: 'skill',
      pickNo: 1,
      payload: { skill: 'test/athletics' },
    };
    const next = run(
      character({ background: 'test/soldier' }),
      sources,
      setFeatureChoices([drill]),
      setBackground('test/sage')
    );
    expect(next.featureChoices).toEqual([]);
    expect(next.skills).toEqual([]);
  });
});

describe('hit points', () => {
  it('follow a new character’s class level', () => {
    const next = run(of(fighter), context([fighter]), setClassLevel(0, 5));
    expect(next.hp.max).toBeGreaterThan(10);
  });

  it('take in what a subclass gives for each level when it is chosen', () => {
    const resilience = { ...feature('test/resilience', [], 3), hpPerLevel: 1 };
    const sorcerer: ClassChoice = {
      ...fighter,
      subclasses: [
        {
          ref: 'test/draconic',
          name: 'Draconic',
          unlockLevel: 3,
          features: [resilience],
          skills: [],
          tools: [],
        },
      ] as unknown as ClassChoice['subclasses'],
    };
    const start = run(of(sorcerer), context([sorcerer]), setClassLevel(0, 3));
    const next = run(start, context([sorcerer]), setSubclass(0, 'test/draconic'));
    expect(next.hp.max).toBe(start.hp.max + 3);
    expect(next.hp.current).toBe(next.hp.max);
  });

  it('are left alone on a stored character', () => {
    const start = { ...of(fighter), hp: { max: 7, current: 3, temp: 0 } };
    const next = run(start, context([fighter], { isNew: false }), setClassLevel(0, 5));
    expect(next.hp).toEqual(start.hp);
  });
});

describe('replacing a feat takes everything it brought', () => {
  const content = {
    ...emptyContent(),
    feats: [
      {
        ref: 'test/skilled',
        name: 'Skilled',
        description: '',
        choices: [
          choiceOf('skill', 'skill'),
          choiceOf('tool', 'tool'),
          choiceOf('language', 'language'),
          choiceOf('invocation', 'invocation'),
          choiceOf('feat', 'origin_feat'),
        ],
      },
    ],
    backgrounds: [
      { ref: 'test/soldier', features: [], skills: [], tools: [], toolChoice: null },
      { ref: 'test/sage', features: [], skills: [], tools: [], toolChoice: null },
    ],
  } as unknown as CreationContext['content'];
  const improving = {
    ...fighter,
    grantSlots: [{ level: 4, kind: 'asi_or_feat', opens: 1 }],
  } as ClassChoice;
  const sources = context([fighter, improving, wizard], { content });
  const picks = (
    [
      ['skill', { skill: 'test/history' }],
      ['tool', { tool: 'test/lute' }],
      ['language', { language: 'test/elvish' }],
      ['invocation', { invocation: 'test/blast' }],
      ['feat', { feat: 'test/tough' }],
    ] as const
  ).map(([choiceKey, payload]) => ({ feature: 'test/skilled', choiceKey, pickNo: 1, payload }));
  const slot = {
    class: improving.ref,
    level: 4,
    kind: 'asi_or_feat',
    pickNo: 1,
    feat: 'test/skilled',
    item: null,
  };

  function expectNothingLeft(next: Character): void {
    expect(next.featureChoices).toEqual([]);
    expect(next.skills).toEqual([]);
    expect(next.tools).toEqual([]);
    expect(next.languages).toEqual([]);
    expect(next.invocations).toEqual([]);
    expect(next.originFeats.map((entry) => entry.feat)).not.toContain('test/tough');
  }

  function withPicks(start: Character): Character {
    const next = run(start, sources, setFeatureChoices(picks));
    expect(next.skills).toHaveLength(1);
    expect(next.tools).toHaveLength(1);
    expect(next.languages).toHaveLength(1);
    expect(next.invocations).toHaveLength(1);
    expect(next.originFeats.map((entry) => entry.feat)).toContain('test/tough');
    return next;
  }

  const fromBackground = () =>
    withPicks(
      character({
        background: 'test/soldier',
        originFeats: [{ feat: 'test/skilled', origin: 'background' }],
      })
    );
  const fromSlot = () =>
    withPicks({
      ...character(),
      classes: [{ class: improving.ref, level: 4, subclass: null }],
      grantPicks: [slot],
    } as Character);

  it('when the background step picks another feat', () => {
    const next = run(
      fromBackground(),
      sources,
      setOriginFeats([{ feat: 'test/alert', origin: 'background' }])
    );
    expectNothingLeft(next);
    expect(next.originFeats).toEqual([{ feat: 'test/alert', origin: 'background' }]);
  });

  it('when the background changes', () => {
    expectNothingLeft(run(fromBackground(), sources, setBackground('test/sage')));
  });

  it('when the slot takes another feat', () => {
    const next = run(
      fromSlot(),
      sources,
      setGrants({ grantPicks: [{ ...slot, feat: 'test/alert' }], asiBonuses: [] } as never)
    );
    expectNothingLeft(next);
  });

  it('when the level drops below the slot', () => {
    expectNothingLeft(run(fromSlot(), sources, setClassLevel(0, 3)));
  });

  it('when the class goes', () => {
    expectNothingLeft(run(fromSlot(), sources, removeClass(0)));
  });

  it('when the class changes', () => {
    expectNothingLeft(run(fromSlot(), sources, setClass(0, wizard.ref)));
  });
});

describe('the starting package of a class that stops being first', () => {
  const kit = (ref: string, owner: string, ownerKind: string, item: string, gold: number) => ({
    ref,
    name: ref,
    owner,
    ownerKind,
    entries: [
      { entryNo: 1, kind: 'item', item, quantity: 1, moneyCp: null, from: [] },
      { entryNo: 2, kind: 'money', item: null, quantity: null, moneyCp: gold, from: [] },
    ],
  });
  const content = {
    ...emptyContent(),
    startingEquipment: [
      kit('test/fighter-a', fighter.ref, 'class', 'test/sword', 500),
      kit('test/soldier-a', 'test/soldier', 'background', 'test/sack', 300),
    ],
  } as unknown as CreationContext['content'];
  const sources = context([fighter, wizard, rogue], { content });
  const carried = (item: string) => ({ item, quantity: 1, equipped: false, attuned: false });
  const start = () => ({
    ...of(fighter, rogue),
    background: 'test/soldier',
    items: [carried('test/sword'), carried('test/sack'), carried('test/own')],
    goldCp: 800,
    startingOptions: ['test/fighter-a', 'test/soldier-a'],
  });

  function expectKitGone(next: Character): void {
    expect(next.items.map((entry) => entry.item)).toEqual(['test/sack', 'test/own']);
    expect(next.goldCp).toBe(300);
    expect(next.startingOptions).toEqual(['test/soldier-a']);
  }

  it('leaves with its gold when the class changes', () => {
    expectKitGone(run(start(), sources, setClass(0, wizard.ref)));
  });

  it('leaves when the first class is removed', () => {
    expectKitGone(run(start(), sources, removeClass(0)));
  });

  it('stays when a later class goes', () => {
    const next = run(start(), sources, removeClass(1));

    expect(next.items).toEqual(start().items);
    expect(next.goldCp).toBe(800);
  });
});

describe('portrait', () => {
  const sources = context([]);

  it('sets the picture and keeps the name', () => {
    const named = { ...emptyCharacter('test-uuid', 'Bran'), image: { src: null, altText: 'old' } };

    const next = run(named, sources, setPortrait('file:///portrait.jpg'));

    expect(next.image).toEqual({ src: 'file:///portrait.jpg', altText: 'old' });
    expect(next.name).toBe('Bran');
  });

  it('removes the picture with null', () => {
    const framed = {
      ...emptyCharacter('test-uuid', 'Bran'),
      image: { src: 'file:///portrait.jpg', altText: null },
    };

    expect(run(framed, sources, setPortrait(null)).image.src).toBeNull();
  });
});
