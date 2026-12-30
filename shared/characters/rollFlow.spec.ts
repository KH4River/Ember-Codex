import { describe, expect, it, vi } from 'vitest';

import type { PlayStep } from './sheetPlay';
import { EN } from '../i18n/en';
import { renderDisplay, text, translate, type MessageRef } from '../i18n/messages';
import type { SheetCombatSave, SheetData } from '../models/Sheet';
import {
  action,
  concentrating,
  damagingConcentration,
  sheetEffect,
  sheetWith,
  spell,
  step,
} from '../testing/sheet-fixture';
import { effectsWithSkill, modeWithSkill, rollFlow, type Prompt } from './rollFlow';
import { rowButtons } from './sheetActions';
import type { ActionCost, ActionDetail } from '../models/Sheet';
import { createSheetStore } from './sheetStore';

const env = {
  t: (message: MessageRef) => translate(EN, message),
  render: (value: Parameters<typeof renderDisplay>[1]) => renderDisplay(EN, value),
  now: () => Date.parse('2026-12-12T12:00:00Z'),
  random: () => 0.5,
};

const opened = async (
  overrides: Partial<SheetData> = {},
  current = 10,
  hold?: (write: () => void) => void
) => {
  // The spells these tests cast need a slot to spend.
  const slots = [{ pool: 'spellcasting' as const, level: 1, max: 4 }];
  const base = sheetWith({ spellSlotMax: slots, ...overrides });
  const sheet = { ...base, character: { ...base.character, hp: { max: 40, current, temp: 0 } } };
  const saves: SheetCombatSave[] = [];
  const store = createSheetStore(
    {
      loadSheet: async () => sheet,
      loadCharacter: async () => null,
      saveCharacter: async () => 'test-uuid',
      getSettings: async () => ({
        uiLocale: 'en' as const,
        uiScheme: 'dark' as const,
        uiAccent: 'ember' as const,
        rollPreferences: { spell_attack: 'ask' as const, initiative: 'ask' as const },
      }),
      saveCombatState: async (_uuid: string, state: SheetCombatSave) => {
        saves.push(state);
      },
    },
    'test-uuid'
  );
  await store.load();
  return { store, saves, flow: rollFlow(store, env, hold) };
};

/** A spell attack that opens a concentration window and asks who it lands on. */
const hex = (): PlayStep => {
  const { cast } = damagingConcentration();
  const attack = step({ kind: 'attack', proficiency: 'spell' });
  const window = { ...cast.steps[1], askOnSelf: true };
  return { action: { ...cast, steps: [attack, window] }, step: attack, effects: [window] };
};

/** A character who is asked how many dice to throw for a concentration save. */
const askingConcentrationSaves = () => {
  const { character } = sheetWith();
  return {
    ...character,
    rules: { ...character.rules, rollPreferences: { concentration_save: 'ask' as const } },
  };
};

/** One class at level 3 with a d8. With `random` at 0.5 each die shows 5. */
const levelThree = (): Partial<SheetData> => ({
  character: {
    ...sheetWith().character,
    classes: [{ class: 'test/fighter', level: 3, subclass: null }],
  },
  classes: [
    {
      ref: 'test/fighter',
      name: 'Fighter',
      level: 3,
      hitDie: 8,
      spellcastingAbility: null,
      castingProgression: 'none',
    },
  ],
});

const logged = (store: ReturnType<typeof createSheetStore>) =>
  store.state().sheet?.rollLog.map((entry) => [entry.messageKey, entry.values]);

const expectPrompt = <K extends Prompt['kind']>(prompt: Prompt | null, kind: K) => {
  expect(prompt?.kind).toBe(kind);
  return prompt as Extract<Prompt, { kind: K }>;
};

/** A spell with a Metamagic option and the points to pay for it. */
const empowered = () => {
  const { cast } = damagingConcentration();
  const attack = step({ kind: 'attack', proficiency: 'spell' });
  const option = {
    ref: 'test/quick',
    name: 'Quickened',
    description: null,
    cost: 2,
    resource: 'test/sorcery',
  };
  const points = { ref: 'test/sorcery', name: 'Sorcery Points', spent: 0, maxOverride: 5 };
  return {
    play: { action: { ...cast, steps: [attack] }, step: attack, effects: [] },
    option,
    resources: [points as never],
  };
};

describe('a cast with Metamagic', () => {
  it('spends the option once the dice are thrown', async () => {
    const { play, option, resources } = empowered();
    const { flow, store } = await opened({ resources });

    flow.castWith(play, option);
    expect(store.state().sheet?.resources[0].spent).toBe(0);
    expectPrompt(flow.pending(), 'mode').choose('normal');

    expect(store.state().sheet?.resources[0].spent).toBe(2);
  });

  it('spends nothing when the cast is cancelled', async () => {
    const { play, option, resources } = empowered();
    const { flow, store } = await opened({ resources });

    flow.castWith(play, option);
    flow.cancel();

    expect(store.state().sheet?.resources[0].spent).toBe(0);
  });

  it('casts with no option picked', async () => {
    const { play, resources } = empowered();
    const { flow, store } = await opened({ resources });

    flow.castWith(play, null);
    expectPrompt(flow.pending(), 'mode').choose('normal');

    expect(store.state().sheet?.resources[0].spent).toBe(0);
  });
});

describe('spellExtra', () => {
  it('rolls damage on its own and healing again without spending', async () => {
    const { cast } = damagingConcentration();
    const heal = step({ kind: 'heal', dice: '2d8', damage: [] });
    const blow = step({ damage: [{ dice: '1d6', type: 'fire' }] });
    const { flow, store } = await opened();

    flow.spellExtra({ text: '1d6', damage: { cast, step: blow, text: '1d6' } });
    expectPrompt(flow.pending(), 'result');
    flow.cancel();
    flow.spellExtra({ text: 'Heal', again: { action: { ...cast, costs: [] }, step: heal, effects: [] } });

    expectPrompt(flow.pending(), 'result');
    expect(store.state().sheet?.spellSlots).toEqual([]);
  });
});

describe('rollFlow', () => {
  it('asks about concentration, then the target, then the dice, then shows the roll', async () => {
    const { flow, store } = await opened({ concentration: concentrating('Bless') });

    flow.start(hex());
    const replace = expectPrompt(flow.pending(), 'replace');
    expect([replace.name, replace.held]).toEqual(['Moonbeam', 'Bless']);
    replace.confirm();
    expectPrompt(flow.pending(), 'onSelf').choose(true);
    expectPrompt(flow.pending(), 'mode').choose('normal');

    expectPrompt(flow.pending(), 'result');
    expect(store.state().sheet?.concentration?.name).toBe('Moonbeam');
    expect(store.state().sheet?.spellSlots).toHaveLength(1);
  });

  it('spends and saves nothing when any prompt is cancelled', async () => {
    const { flow, store, saves } = await opened({ concentration: concentrating('Bless') });
    const before = store.state().sheet;

    flow.start(hex());
    flow.cancel();
    flow.start(hex());
    expectPrompt(flow.pending(), 'replace').confirm();
    flow.cancel();
    flow.start(hex());
    expectPrompt(flow.pending(), 'replace').confirm();
    expectPrompt(flow.pending(), 'onSelf').choose(true);
    flow.cancel();
    await store.flush();

    expect(flow.pending()).toBeNull();
    expect(store.state().sheet).toBe(before);
    expect(saves).toEqual([]);
  });

  it('ignores a second start while a prompt is open', async () => {
    const { flow } = await opened({ concentration: concentrating('Bless') });
    flow.start(hex());
    const first = flow.pending();

    flow.start(hex());

    expect(flow.pending()).toBe(first);
  });

  it('takes one answer from a prompt however often it is tapped', async () => {
    const { flow, store } = await opened();
    flow.start(hex());
    expectPrompt(flow.pending(), 'onSelf').choose(true);
    const mode = expectPrompt(flow.pending(), 'mode');

    mode.choose('normal');
    mode.choose('normal');

    expect(store.state().sheet?.spellSlots).toEqual([expect.objectContaining({ spent: 1 })]);
  });

  it('asks for a save for each hit taken while concentrating', async () => {
    const { flow } = await opened({ concentration: concentrating('Bless') }, 40);

    flow.damage(24);
    flow.damage(4);

    expect(expectPrompt(flow.pending(), 'concentrationSave').dc).toBe(12);
    flow.cancel();
    expectPrompt(flow.pending(), 'concentrationSave').roll();
    expectPrompt(flow.pending(), 'result');
  });

  it('asks for no save when the damage drops the character', async () => {
    const { flow, store } = await opened({ concentration: concentrating('Bless') });

    flow.damage(30);

    expect(flow.pending()).toBeNull();
    expect(store.state().sheet?.concentration).toBeNull();
  });

  it('rolls initiative after asking how many dice', async () => {
    const { flow, store } = await opened();

    flow.initiative();
    expectPrompt(flow.pending(), 'mode').choose('advantage');

    expect(expectPrompt(flow.pending(), 'result').card.dice).toHaveLength(2);
    expect(store.state().sheet?.rollLog).toHaveLength(1);
  });

  it('rolls a death save only at 0 hit points', async () => {
    const standing = await opened();
    standing.flow.deathSave();
    expect(standing.flow.pending()).toBeNull();

    const down = await opened({}, 0);
    down.flow.deathSave();

    expectPrompt(down.flow.pending(), 'result');
    expect(down.store.state().sheet?.combat.deathSaveSuccesses).toBe(1);
  });

  it('rolls damage on its own and writes it', async () => {
    const hit = step({ damage: [{ dice: '1d8', type: 'slashing' }] });
    const axe = action({ steps: [hit] });
    const { flow, store } = await opened({ actions: [axe] });

    flow.damageRoll(axe, hit);

    expect(expectPrompt(flow.pending(), 'result').card.total).toBe(5);
    expect(store.state().sheet?.rollLog).toHaveLength(1);
  });

  it('rolls the damage of a spell as the type it was cast with', async () => {
    const hit = step({ damage: [{ dice: '3d8', type: 'acid' }] });
    const orb = action({ ref: 'spell:test/orb:test/mage', steps: [hit] });
    const { flow, store } = await opened();

    flow.chooseDamageType(orb.ref, 'fire');
    flow.damageRoll(orb, hit);

    const log = JSON.stringify(store.state().sheet?.rollLog);
    expect([log.includes('Fire'), log.includes('Acid')]).toEqual([true, false]);
  });

  it('remembers the damage type a spell was cast with', async () => {
    const { flow } = await opened();

    expect(flow.damageType('spell:test/orb:test/mage')).toBeNull();
    flow.chooseDamageType('spell:test/orb:test/mage', 'fire');

    expect(flow.damageType('spell:test/orb:test/mage')).toBe('fire');
  });

  it('uses a reaction and ignores one that is used up', async () => {
    const parry = action({ mitigation: { operation: 'half' } as never, oncePer: 'long_rest' });
    const { flow, store } = await opened({ actions: [parry] });

    flow.reaction(parry);
    flow.cancel();
    flow.reaction(parry);

    expect(store.state().sheet?.rollLog).toHaveLength(1);
  });

  const shown = (prompt: Prompt | null) =>
    expectPrompt(prompt, 'logged').entries.map((entry) => entry.label);

  it('shows what a halving reaction wrote, as it has no card', async () => {
    const parry = action({ mitigation: { operation: 'half' } as never });
    const { flow } = await opened({ actions: [parry] });

    flow.reaction(parry);

    expect(shown(flow.pending())).toEqual(['Fate Bolt: damage halved (round down)']);
  });

  it('shows what a use that rolls nothing wrote', async () => {
    const note = step({ kind: 'note', label: text('Look around') });
    const look = action({ steps: [note] });
    const { flow } = await opened({ actions: [look] });

    flow.start({ action: look, step: note, effects: [] });

    expect(shown(flow.pending())).toEqual(['Fate Bolt: Look around']);
  });

  it('shows what an overridden action wrote, and tells the views', async () => {
    const dash = action({ key: 'dash', name: text('Dash') });
    const nimble = sheetEffect({
      actionOverrides: [{ action: 'dash', activation: 'bonus_action' }],
    });
    const { flow } = await opened({ actions: [dash], effects: [nimble] });
    let told = 0;
    flow.subscribe(() => told++);

    flow.override(dash);

    expect(shown(flow.pending())).toEqual(['Dash: Bonus action']);
    expect(told).toBe(1);
  });

  it('runs what follows a cast once, and not on a cancel', async () => {
    const { flow } = await opened();
    const after = vi.fn();

    flow.start(hex(), after);
    flow.cancel();
    expect(after).not.toHaveBeenCalled();

    flow.start(hex(), after);
    expectPrompt(flow.pending(), 'onSelf').choose(false);
    expectPrompt(flow.pending(), 'mode').choose('normal');
    expect(after).toHaveBeenCalledTimes(1);
  });

  it('shows a death save and writes it when its holder says so', async () => {
    let write: () => void = () => {};
    const { flow, store } = await opened({}, 0, (held) => (write = held));

    flow.deathSave();
    const card = expectPrompt(flow.pending(), 'result');
    expect(store.state().sheet?.combat.deathSaveSuccesses).toBe(0);
    flow.deathSave();
    expect(flow.pending()).toBe(card);

    write();
    expect(store.state().sheet?.combat.deathSaveSuccesses).toBe(1);
  });

  it('drops the saves owed once concentration ends', async () => {
    const { flow, store } = await opened({ concentration: concentrating('Bless') }, 40);
    flow.damage(4);
    flow.damage(4);
    expectPrompt(flow.pending(), 'concentrationSave');

    store.update((sheet) => ({ ...sheet, concentration: null }));

    expect(flow.pending()).toBeNull();
  });

  it('keeps the save owed when the dice question is cancelled', async () => {
    const { flow } = await opened(
      { concentration: concentrating('Bless'), character: askingConcentrationSaves() },
      40
    );
    flow.damage(24);
    expectPrompt(flow.pending(), 'concentrationSave').roll();
    expectPrompt(flow.pending(), 'mode');

    flow.cancel();

    expect(expectPrompt(flow.pending(), 'concentrationSave').dc).toBe(12);
  });

  it('rolls an ability check, a saving throw and a skill', async () => {
    const { flow, store } = await opened();

    flow.abilityCheck('STR');
    flow.cancel();
    flow.savingThrow('STR');
    flow.cancel();
    flow.skillCheck({
      ref: 'test/skill',
      name: 'Test Skill',
      ability: 'STR',
      proficient: false,
      expertise: false,
      modifier: 0,
    });

    expect(logged(store)).toEqual([
      ['sheet.log.check', { action: 'Strength' }],
      ['sheet.log.save', { action: 'Strength' }],
      ['sheet.log.check', { action: 'Test Skill' }],
    ]);
  });

  it('spends no more hit dice on a short rest than the level', async () => {
    const { flow, store } = await opened(levelThree(), 10);

    expect(flow.shortRest({ 8: 9 })).toBe(3);

    expect(store.state().sheet?.character.hp.current).toBe(25);
    expect(store.state().sheet?.character.rests.short).toBe(1);
    expect(expectPrompt(flow.pending(), 'result').card.total).toBe(15);
  });

  it('shows no card for a short rest without hit dice', async () => {
    const { flow, store } = await opened();

    expect(flow.shortRest({})).toBe(0);

    expect(flow.pending()).toBeNull();
    expect(store.state().sheet?.character.rests.short).toBe(1);
  });

  it('drops an unanswered roll and the owed saves on a long rest', async () => {
    const { flow, store } = await opened({ concentration: concentrating('Bless') }, 40);
    flow.damage(4);

    flow.longRest();

    expect(flow.pending()).toBeNull();
    expect(store.state().sheet?.character.rests.long).toBe(1);
  });
});

describe('rollFlow damage type', () => {
  it('rolls the first damage type of a choice until another is picked', async () => {
    const orb = spell({ ref: 'test/orb', level: 0, damageTypeChoices: ['acid', 'fire'] });
    const row = action({
      ref: 'spell:test/orb:granted',
      ownerKind: 'spell',
      owner: 'test/orb',
      source: 'spell',
      steps: [step({ kind: 'damage', damage: [{ dice: '1d8', type: 'cold' }] })],
    });
    const { flow, store } = await opened({ spells: [orb], actions: [row] });
    const lastDetail = () => store.state().sheet?.rollLog.at(-1)?.detail;

    expect(flow.damageType(row.ref)).toBe('acid');
    flow.damageRoll(row, row.steps[0]);
    expect(lastDetail()).toContain('Acid');
    flow.cancel();
    flow.chooseDamageType(row.ref, 'fire');
    flow.damageRoll(row, row.steps[0]);
    expect(lastDetail()).toContain('Fire');
  });
});

describe('rollFlow saving throws forced on others', () => {
  it('logs a saving throw without rolling it', async () => {
    const row = action({
      costs: [{ kind: 'resource', resource: 'test/breath', amount: 1 } as never],
      steps: [step({ kind: 'save', ability: 'DEX', dc: 15 })],
    });
    const resource = { ref: 'test/breath', name: 'Breath', spent: 0, maxOverride: 2 } as never;
    const { flow, store } = await opened({ actions: [row], resources: [resource] });

    flow.start({ action: row, step: row.steps[0], effects: [] });

    const entry = store.state().sheet?.rollLog.at(-1);
    expect(entry?.messageKey).toBe('sheet.log.save');
    expect(entry?.total).toBeNull();
    expect(entry?.detail).toContain('15');
    expect(store.state().sheet?.resources[0].spent).toBe(1);
  });
});

describe('rollFlow cast', () => {
  it('keeps the type chosen and throws the cast', async () => {
    const orb = spell({ ref: 'test/orb', level: 0, damageTypeChoices: ['acid', 'fire'] });
    const row = action({
      ref: 'spell:test/orb:granted',
      source: 'spell',
      ownerKind: 'spell',
      owner: 'test/orb',
      steps: [step({ kind: 'attack', damage: [{ dice: '1d8', type: 'cold' }] })],
    });
    const { flow, store } = await opened({ spells: [orb], actions: [row] });
    const cast = { spell: orb, action: row, needsSlot: false, castLevels: [] };

    flow.cast({ cast, level: 0, damageType: 'fire' });

    expect(flow.damageType(row.ref)).toBe('fire');
    expect(store.state().sheet?.rollLog.at(-1)?.messageKey).toBe('sheet.log.attack');
  });
});

describe('a feature that costs a spell slot', () => {
  const burst = action({
    ref: 'test/burst',
    costs: [{ kind: 'spell_slot', pool: 'spellcasting', level: 1, amount: 1 } as ActionCost],
    steps: [step({ kind: 'apply_effect' })],
  });
  const slots = (spent: number): Partial<SheetData> => ({
    actions: [burst],
    spellSlotMax: [{ pool: 'spellcasting', level: 1, max: 2 }],
    spellSlots: [
      {
        pool: 'spellcasting',
        slotLevel: 1,
        spent,
        shortRestGeneration: 0,
        longRestGeneration: 0,
      },
    ],
  });
  const play: PlayStep = { action: burst, step: burst.steps[0], effects: [] };

  it('is used while a slot is left', async () => {
    const { store, flow } = await opened(slots(1));

    flow.start(play);

    expect(store.state().sheet?.spellSlots[0].spent).toBe(2);
    expect(rowButtons(store.state().sheet!, burst).noSlot).toBe(true);
  });

  it('is refused with no slot left', async () => {
    const { store, flow } = await opened(slots(2));
    const before = store.state().sheet;

    flow.start(play);
    flow.reaction({ ...burst, mitigation: { operation: 'half' } } as ActionDetail);

    expect(store.state().sheet).toBe(before);
  });
});

describe('rollFlow tool check', () => {
  const NATURE = 'srd/nature';
  const MEDICINE = 'srd/medicine';

  /** An INT tool, at level 1 with every ability at 10, so only the bonus of 2
   *  shows in the total. */
  const trained = async (
    proficient: string[] = [],
    preference: 'ask' | 'never' = 'never',
    effects: SheetData['effects'] = [],
    expert: string[] = []
  ) => {
    const base = sheetWith();
    return opened({
      character: {
        ...base.character,
        classes: [{ class: 'srd/wizard', level: 1, subclass: null }],
        skills: [
          ...proficient.map((skill) => ({ skill, proficient: true, expertise: false })),
          ...expert.map((skill) => ({ skill, proficient: true, expertise: true })),
        ],
        rules: { ...base.character.rules, rollPreferences: { ability_check: preference } },
      },
      skills: [
        { ref: MEDICINE, name: 'Medicine', ability: 'WIS' },
        { ref: NATURE, name: 'Nature', ability: 'INT' },
      ],
      effects,
      training: {
        armourTypes: [],
        weaponCategories: [],
        weaponLimits: [],
        tools: [
          { ref: 'srd/kit', name: 'Kit', ability: 'INT' },
          { ref: 'srd/old', name: 'Old Tool', ability: null },
        ],
        languages: [],
      },
    });
  };

  const hindering = {
    ref: 'test/effect',
    source: 'test/source',
    name: 'Hindered',
    speeds: [],
    senses: [],
    abilityModifiers: [],
    armourClass: null,
    rollModifiers: [
      {
        scope: 'ability_check',
        ability: null,
        kind: 'disadvantage',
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
    requiresActive: false,
    critThreshold: null,
    weaponProperties: [],
    conditionModifiers: [],
    damageModifiers: [],
    saveProficiencies: [],
    actionOverrides: [],
  } as unknown as SheetData['effects'][number];

  it('rolls at once with ability and proficiency when no skill can help', async () => {
    const { flow, store } = await trained();

    flow.toolCheck('srd/kit');

    const { card } = expectPrompt(flow.pending(), 'result');
    expect(card.dice).toHaveLength(1);
    // The die lands on 11; the Proficiency Bonus adds 2.
    expect(card.total).toBe(13);
    expect(logged(store)).toEqual([['sheet.log.check', { action: 'Kit' }]]);
  });

  it('asks even on Never when a proficient skill could help', async () => {
    const { flow } = await trained([MEDICINE]);

    flow.toolCheck('srd/kit');

    const prompt = expectPrompt(flow.pending(), 'mode');
    expect(prompt.skills).toMatchObject([{ ref: MEDICINE, label: 'Medicine' }]);
    expect(prompt.preselected).toBeNull();
  });

  it("opens on a skill of the tool's ability", async () => {
    const { flow } = await trained([MEDICINE, NATURE]);

    flow.toolCheck('srd/kit');

    const prompt = expectPrompt(flow.pending(), 'mode');
    expect(prompt.skills.map((skill) => skill.ref)).toEqual([NATURE, MEDICINE]);
    expect(prompt.preselected).toBe(NATURE);
    expect(modeWithSkill(prompt, prompt.preselected)).toBe('advantage');
    expect(modeWithSkill(prompt, null)).toBe('normal');
  });

  it('names the skill as the reason for Advantage', async () => {
    const { flow } = await trained([NATURE]);

    flow.toolCheck('srd/kit');
    expectPrompt(flow.pending(), 'mode').choose('advantage', NATURE);

    const { card } = expectPrompt(flow.pending(), 'result');
    expect(card.dice).toHaveLength(2);
    expect(JSON.stringify(card)).toContain('Advantage: Nature');
  });

  it('makes a plain roll of a skill against Disadvantage', async () => {
    const { flow } = await trained([NATURE], 'never', [hindering]);

    flow.toolCheck('srd/kit');

    const prompt = expectPrompt(flow.pending(), 'mode');
    expect(modeWithSkill(prompt, NATURE)).toBe('normal');
    expect(modeWithSkill(prompt, null)).toBe('disadvantage');
  });

  /** An effect that touches only checks with Nature. */
  const onNature = (kind: 'disadvantage' | 'flat', amount: number) =>
    ({
      ...hindering,
      rollModifiers: [
        { ...hindering.rollModifiers[0], scope: 'skill_check', skill: 'nature', kind, amount },
      ],
    }) as SheetData['effects'][number];

  it("takes the picked skill's own Disadvantage", async () => {
    const { flow } = await trained([MEDICINE, NATURE], 'never', [onNature('disadvantage', 0)]);

    flow.toolCheck('srd/kit');

    const prompt = expectPrompt(flow.pending(), 'mode');
    expect(modeWithSkill(prompt, NATURE)).toBe('normal');
    expect(effectsWithSkill(prompt, NATURE)).toHaveLength(1);
    expect(modeWithSkill(prompt, MEDICINE)).toBe('advantage');
    expect(effectsWithSkill(prompt, MEDICINE)).toEqual([]);
    expect(effectsWithSkill(prompt, null)).toEqual([]);
  });

  it("adds the picked skill's own bonus, and only that skill's", async () => {
    const { flow } = await trained([NATURE], 'never', [onNature('flat', 3)]);
    flow.toolCheck('srd/kit');
    expectPrompt(flow.pending(), 'mode').choose('normal', NATURE);
    expect(expectPrompt(flow.pending(), 'result').card.total).toBe(16);

    flow.cancel();
    flow.toolCheck('srd/kit');
    expectPrompt(flow.pending(), 'mode').choose('normal', null);
    expect(expectPrompt(flow.pending(), 'result').card.total).toBe(13);
  });

  it('doubles the Proficiency Bonus for Expertise in the picked skill', async () => {
    const { flow } = await trained([], 'never', [], [NATURE]);

    flow.toolCheck('srd/kit');
    expectPrompt(flow.pending(), 'mode').choose('normal', NATURE);

    expect(expectPrompt(flow.pending(), 'result').card.total).toBe(15);
  });

  it('names every source of Advantage, the skill with them', async () => {
    const rage = {
      ...hindering,
      name: 'Rage',
      rollModifiers: [{ ...hindering.rollModifiers[0], kind: 'advantage' }],
    } as SheetData['effects'][number];
    const { flow } = await trained([NATURE], 'never', [rage]);

    flow.toolCheck('srd/kit');
    expectPrompt(flow.pending(), 'mode').choose('advantage', NATURE);

    const { card } = expectPrompt(flow.pending(), 'result');
    expect(JSON.stringify(card)).toContain('Advantage: Rage, Nature');
  });

  it('does nothing for a tool without an ability or an unknown one', async () => {
    const { flow } = await trained([NATURE]);

    flow.toolCheck('srd/old');
    flow.toolCheck('srd/none');

    expect(flow.pending()).toBeNull();
  });
});
