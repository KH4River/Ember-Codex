import { EN } from '../i18n/en';
import { renderDisplay, text, translate, type DisplayText } from '../i18n/messages';
import type { ActionDetail, ActionStep } from '../models/Sheet';
import {
  action,
  damagingConcentration,
  deepFreeze,
  sheetWith,
  step,
} from '../testing/sheet-fixture';
import type { RollEnv } from './sheetOutcomes';
import {
  asksOnSelf,
  castElsewhere,
  checkRoll,
  primaryStep,
  resolveStep,
  spellStep,
  useOverride,
  useReaction,
  type PlayStep,
} from './sheetPlay';

const NOW = Date.parse('2026-12-12T12:00:00Z');

const env: RollEnv = {
  t: (message) => translate(EN, message),
  render: (value: DisplayText) => renderDisplay(EN, value),
  now: () => NOW,
  random: () => 0.5,
  why: null,
};

const unspent = { turn: new Set<number>(), rest: new Set<number>() };

const spellAction = (steps: ActionStep[], overrides: Partial<ActionDetail> = {}): ActionDetail =>
  action({
    ref: 'spell:test/spell:test/mage',
    name: text('Bolt'),
    source: 'spell',
    ownerKind: 'spell',
    owner: 'test/spell',
    slotLevel: 1,
    steps,
    ...overrides,
  });

const attack = step({ kind: 'attack', proficiency: 'spell' });
const damage = step({ kind: 'damage', damage: [{ dice: '1d8', type: 'fire' }], dice: '1d8' });
const heal = step({ kind: 'heal', dice: '1d4' });
const effect = step({ kind: 'apply_effect', label: text('Ward') });
const note = step({ kind: 'note', label: text('Look') });

describe('spellStep', () => {
  const picked = (steps: ActionStep[]) => spellStep(spellAction(steps), 1, 1, null)?.step.kind;

  it('picks the attack, then damage, heal, effect and the first step', () => {
    expect(picked([note, effect, heal, damage, attack])).toBe('attack');
    expect(picked([note, effect, heal, damage])).toBe('damage');
    expect(picked([note, effect, heal])).toBe('heal');
    expect(picked([note, effect])).toBe('apply_effect');
    expect(picked([note])).toBe('note');
    expect(picked([])).toBeUndefined();
  });

  it('carries the other effect steps beside it', () => {
    const play = spellStep(spellAction([damage, effect]), 1, 1, null);
    expect(play?.effects).toEqual([effect]);
  });

  it('scales the step once when cast above its level', () => {
    const scaling = [
      { level: 3, damage: [{ dice: '3d8', type: 'fire' as const }], heal: null, note: 'Bigger' },
    ];
    const play = spellStep(spellAction([damage], { scaling }), 1, 3, null);
    expect(play?.step.damage.map((entry) => entry.dice)).toEqual(['3d8']);
    expect(env.render(play!.action.name)).toBe('Bolt (slot level 3)');
    expect(play?.action.steps.filter((entry) => entry.kind === 'note')).toHaveLength(1);
  });

  it('puts the chosen damage type on the step', () => {
    const play = spellStep(spellAction([damage]), 1, 1, 'cold');
    expect(play?.step.damage[0]?.type).toBe('cold');
  });
});

describe('primaryStep', () => {
  it('prefers the attack, then a save or check, then the first step', () => {
    const save = step({ kind: 'save', dc: 13 });
    expect(primaryStep(action({ steps: [note, save, attack] }))?.step).toBe(attack);
    expect(primaryStep(action({ steps: [note, save] }))?.step).toBe(save);
    expect(primaryStep(action({ steps: [note] }))?.step).toBe(note);
    expect(primaryStep(action({ steps: [] }))).toBeNull();
  });
});

describe('casting on someone else', () => {
  const play: PlayStep = {
    action: action(),
    step: step({ kind: 'heal', askOnSelf: true, healsSelf: true }),
    effects: [
      step({
        kind: 'apply_effect',
        askOnSelf: true,
        effect: 'test/effect',
        condition: 'srd/prone',
      }),
      effect,
    ],
  };

  it('asks when any of the steps says so', () => {
    expect(asksOnSelf(play)).toBe(true);
    expect(asksOnSelf({ action: action(), step: effect, effects: [] })).toBe(false);
  });

  it('strips the effect, the condition and the self-heal from the steps that asked', () => {
    const elsewhere = castElsewhere(play);
    expect(elsewhere.step.healsSelf).toBe(false);
    expect(elsewhere.effects[0]).toMatchObject({ effect: null, condition: null });
    expect(elsewhere.effects[1]).toBe(effect);
  });
});

describe('resolveStep', () => {
  it('spends the slot once for the cast and its effect', () => {
    const { cast } = damagingConcentration();
    const play = spellStep(cast, 1, 1, null)!;
    const sheet = deepFreeze(sheetWith({ actions: [cast] }));
    const result = resolveStep(sheet, play, 'normal', unspent, env)!;
    const next = result.commit(sheet);
    expect(next.spellSlots).toEqual([
      expect.objectContaining({ pool: 'spellcasting', slotLevel: 1, spent: 1 }),
    ]);
    expect(next.concentration?.name).toBe('Moonbeam');
    expect(result.display?.total).toBeGreaterThan(0);
  });

  it('returns null when there is nothing to roll or apply', () => {
    const empty = step({ kind: 'damage', dice: null });
    const play = { action: action({ steps: [empty] }), step: empty, effects: [] };
    expect(resolveStep(deepFreeze(sheetWith()), play, 'normal', unspent, env)).toBeNull();
  });
});

describe('checkRoll', () => {
  it('logs the modifier plus the d20', () => {
    const sheet = deepFreeze(sheetWith());
    const rolled = checkRoll(
      sheet,
      {
        label: { key: 'sheet.log.initiative' },
        modifier: 3,
        kind: 'initiative',
        ability: 'DEX',
        proficient: false,
        skill: false,
      },
      'normal',
      unspent,
      env
    );
    const next = rolled.commit(sheet);
    expect(next.rollLog[0]).toMatchObject({
      kind: 'initiative',
      total: 14,
      messageKey: 'sheet.log.initiative',
    });
    expect(rolled.card.total).toBe(14);
  });
});

describe('useReaction', () => {
  const uncanny = action({
    ref: 'test/dodge',
    name: text('Uncanny Dodge'),
    activation: 'reaction',
    oncePer: 'short_rest',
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
    mitigation: {
      trigger: 'hit',
      operation: 'half',
      dice: null,
      ability: null,
      classRef: null,
      multiplier: 0,
    },
  });

  it('pays the cost and marks the action used', () => {
    const sheet = deepFreeze(sheetWith({ actions: [uncanny] }));
    const next = useReaction(sheet, uncanny, 'normal', unspent, env)!.commit(sheet);
    expect(next.spellSlots[0]?.spent).toBe(1);
    expect(next.actionUses.map((entry) => entry.action)).toEqual(['test/dodge']);
  });

  it('refuses a second use before the rest', () => {
    const sheet = deepFreeze(sheetWith({ actions: [uncanny] }));
    const next = useReaction(sheet, uncanny, 'normal', unspent, env)!.commit(sheet);
    expect(useReaction(next, uncanny, 'normal', unspent, env)).toBeNull();
  });
});

describe('useOverride', () => {
  it('leaves a sheet with no override alone', () => {
    const sheet = deepFreeze(sheetWith());
    expect(useOverride(sheet, action(), env)).toBe(sheet);
  });
});

describe('using a saving throw row', () => {
  const save = step({ kind: 'save', ability: 'DEX', dc: 15 });
  const burn = step({ kind: 'damage', damage: [{ dice: '2d6', type: 'fire' }], dice: '2d6' });
  const pool = { ref: 'test/breath', spent: 0, maxOverride: 3, terms: [] } as never;

  const used = (overrides: Partial<ActionDetail>) => {
    const row = action({ ref: 'breath', steps: [save, burn], ...overrides });
    const sheet = sheetWith({ actions: [row], resources: [pool] });
    const result = resolveStep(sheet, primaryStep(row)!, 'normal', unspent, env);
    return result!.commit(sheet);
  };

  it('logs the DC, rolls nothing and spends what the row costs', () => {
    const after = used({
      costs: [{ kind: 'resource', resource: 'test/breath', amount: 1 } as never],
    });

    expect(after.resources[0].spent).toBe(1);
    expect(after.rollLog).toHaveLength(1);
    expect(after.rollLog[0]).toMatchObject({ total: null });
    expect(after.rollLog[0].detail).toContain('15');
  });

  it('spends what a spend step of the row names', () => {
    const spend = step({ kind: 'spend', resource: 'test/breath', amount: 1 });

    expect(used({ steps: [save, burn, spend] }).resources[0].spent).toBe(1);
  });
});
