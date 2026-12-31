import { describe, expect, it, vi } from 'vitest';

import { groupOf, type ReviewDraft, type ReviewEntry } from '../packs/review';
import { accepted } from './proposals';
import { proposalFrom, suggested, SUGGEST_SCHEMA } from './suggest';

const answer = (kind: string, numbers: number[] = [], words: string[] = []) => ({ kind, numbers, words });
const SPELLS = [{ name: 'Jump', ref: 'srd-5.2.1/jump' }];

describe('proposalFrom', () => {
  it.each([
    ['Your Speed goes up by 5 feet.', answer('speed_bonus', [5]), { effect: { speeds: [{ kind: 'walk', speedDelta: 5 }] } }],
    ['You shrug off fire, gaining Resistance to it.', answer('resistance', [], ['Fire']),
      { effect: { damageModifiers: [{ damageType: 'fire', relation: 'resistant' }] } }],
    ['Pick two skills.', answer('skill_choice', [2]), { choice: { key: 'skill', kind: 'skill', choose: 2 } }],
    ['The Jump spell costs you no slot.', answer('cast_without_slot', [], ['Jump']),
      { free: { spell: 'srd-5.2.1/jump', interval: 'at_will' } }],
    ['It is a fine day.', answer('none'), {}],
  ])('takes %s', (sentence, given, part) => {
    expect(proposalFrom(sentence, given, SPELLS)).toEqual(part);
  });

  it.each([
    ['a number the sentence does not hold', 'Your Speed goes up.', answer('speed_bonus', [5])],
    ['a damage type the sentence does not name', 'You are tough.', answer('resistance', [], ['fire'])],
    ['an ability that is not one', 'Your charmed condition saves improve.', answer('save_advantage', [], ['charmed'])],
    ['a spell nothing knows', 'You can cast Moon Door.', answer('cast_without_slot', [], ['Moon Door'])],
    ['a kind that does not exist', 'You fly.', answer('wings')],
    ['a missing number', 'You see farther.', answer('sense', [], ['darkvision'])],
  ])('throws away %s', (_why, sentence, given) => {
    expect(proposalFrom(sentence, given, SPELLS)).toBeUndefined();
  });
});

const doubt = (sentence: string, proposal?: object) =>
  ({ kind: 'unmapped-mechanic' as const, field: 'description', detail: sentence, sentence, ...(proposal && { proposal }) });
const feat = (notes: ReviewEntry['notes'], entry: object = {}): ReviewEntry =>
  ({ id: 'feats:0', kind: 'feats', page: 1, status: 'check', notes, entry: { key: 'a', name: 'A', ...entry } });
const speed = { effect: { speeds: [{ kind: 'walk' as const, speedDelta: 5 }] } };
const fire = { effect: { damageModifiers: [{ damageType: 'fire', relation: 'resistant' as const }] } };

describe('accepted', () => {
  it('puts the proposal on the entry and clears its doubt', () => {
    const first = accepted(feat([doubt('x', speed), doubt('y', fire)]), 0)!;
    expect(first.status).toBe('check');
    const done = accepted(first, 0)!;
    expect(done.status).toBe('good');
    expect((done.entry as unknown as { effects: unknown[] }).effects).toEqual(
      [{ key: 'a-effect', name: 'A', baseValue: 0, ...speed.effect, ...fire.effect }]);
  });

  it('puts a species proposal on the trait that raised it', () => {
    const species: ReviewEntry = {
      id: 'species:0', kind: 'species', page: 1, status: 'check',
      notes: [{ ...doubt('x', speed), field: 'features', detail: 'Legs: x' }],
      entry: { key: 's', name: 'S', features: [{ key: 's-arms', name: 'Arms' }, { key: 's-legs', name: 'Legs' }] },
    } as ReviewEntry;
    const features = (accepted(species, 0)!.entry as unknown as { features: { effects?: unknown }[] }).features;
    expect(features[0]!.effects).toBeUndefined();
    expect(features[1]!.effects).toEqual([{ key: 's-legs-effect', name: 'Legs', baseValue: 0, ...speed.effect }]);
  });

  it.each([
    ['sets a value already set', { effect: { hpMaxPerLevel: 2 } },
      { effects: [{ key: 'a-effect', name: 'A', baseValue: 0, hpMaxPerLevel: 1 }] }],
    ['repeats a pick', { choice: { key: 'skill', kind: 'skill' as const, choose: 1 } },
      { choices: [{ key: 'skill', kind: 'skill', choose: 1 }] }],
    ['has nowhere to go', { cast: { targets: 2 } }, {}],
  ])('refuses one that %s', (_why, proposal, entry) => {
    expect(accepted(feat([doubt('x', proposal)], entry), 0)).toBeUndefined();
  });
});

describe('suggested', () => {
  const draft = (entries: ReviewEntry[]): ReviewDraft =>
    ({ name: 'B', source: { key: 'b', name: 'B', version: '1', license: null, attribution: null }, entries });

  it('asks only about sentences no wording takes, and keeps what holds up', async () => {
    const ask = vi.fn(async (sentence: string) =>
      (sentence === 'You are 5 feet quicker.' ? answer('speed_bonus', [5]) : answer('speed_bonus', [9])));
    const tick = vi.fn();
    const done = await suggested(draft([feat([
      doubt('You are 5 feet quicker.'), doubt('You are quick.'), doubt('Your Speed increases by 10 feet.'),
    ])]), ask, SPELLS, tick);
    expect(ask.mock.calls.map(([sentence]) => sentence)).toEqual(['You are 5 feet quicker.', 'You are quick.']);
    expect(done.entries[0]!.notes.map((one) => one.proposal)).toEqual([speed, undefined, undefined]);
    expect(groupOf(done.entries[0]!)).toBe('check');
    expect(tick).toHaveBeenLastCalledWith(2, 2);
  });

  it('groups an entry whose every doubt has a proposal under confirm', () => {
    expect(groupOf(feat([doubt('x', speed)]))).toBe('confirm');
    expect(groupOf(feat([doubt('x', speed), doubt('y')]))).toBe('check');
  });

  it('keeps a failed question from ending the rest', async () => {
    const ask = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue(answer('none'));
    const done = await suggested(draft([feat([doubt('One.'), doubt('Two.')])]), ask, [], () => undefined);
    expect(done.entries[0]!.notes.map((one) => one.proposal)).toEqual([undefined, {}]);
  });
});

describe('proposalFrom on a sentence that says more', () => {
  it.each([
    ['While you are raging, your Speed goes up by 10 feet.', answer('speed_bonus', [10])],
    ['Your Speed is reduced by 10 feet.', answer('speed_bonus', [10])],
    ['At level 5, your Speed goes up by 10 feet.', answer('speed_bonus', [10])],
    ['You gain proficiency in eight skills of your choice.', answer('skill_choice', [])],
    ['You have Darkvision with a range of 60 feet.', answer('sense', [60], ['truesight'])],
    ['Your Strength goes up by 1, to a maximum of 20.', answer('ability_increase', [1, 20], ['charisma'])],
    ['Your Speed goes up by 10 feet.', answer('speed_bonus', [10, 30])],
  ])('proposes nothing for %s', (sentence, given) => {
    expect(proposalFrom(sentence, given, SPELLS)).toBeUndefined();
  });

  it.each([
    ['Your Hit Points grow by 1 whenever you gain a level.', answer('hp_per_level', [1]), { effect: { hpMaxPerLevel: 1 } }],
    ["While you're wearing Heavy armor, your Armor Class is 1 higher.", answer('armor_class_bonus', [1]),
      { effect: { armourClass: { kind: 'bonus', base: 1, requiresArmour: true } } }],
    ['Pick four skills.', answer('skill_choice', [4]), { choice: { key: 'skill', kind: 'skill', choose: 4 } }],
  ])('still takes %s', (sentence, given, part) => {
    expect(proposalFrom(sentence, given, SPELLS)).toEqual(part);
  });
});

describe('suggested on two doubts that cannot both be taken', () => {
  it('offers only what can still be accepted', async () => {
    const draft = { name: 'B', source: { key: 'b', name: 'B', version: '1', license: null, attribution: null },
      entries: [feat([doubt('Pick one skill.'), doubt('Pick two skills.')])] };
    const done = await suggested(draft, async () => answer('skill_choice', []), [], () => undefined);
    expect(done.entries[0]!.notes.map((one) => one.proposal !== undefined)).toEqual([true, false]);
  });

  it('stops asking a model that keeps failing, and survives a shapeless answer', async () => {
    const down = vi.fn().mockRejectedValue(new Error('down'));
    const draft = { name: 'B', source: { key: 'b', name: 'B', version: '1', license: null, attribution: null },
      entries: [feat(['1.', '2.', '3.', '4.', '5.'].map((one) => doubt(one)))] };
    await suggested(draft, down, [], () => undefined);
    expect(down).toHaveBeenCalledTimes(3);
    const odd = vi.fn().mockResolvedValue({ kind: 'none' });
    await expect(suggested(draft, odd, [], () => undefined)).resolves.toBeDefined();
  });
});

describe('a proposed cantrip pick', () => {
  it('is left out when the sentence offers more than one list', () => {
    const sentence = 'You learn two cantrips of your choice from the Cleric, Druid, or Wizard spell list.';
    expect(proposalFrom(sentence, answer('cantrip_choice', [2], ['cleric']), [])).toBeUndefined();
  });

  it('adds no swap the sentence does not give', () => {
    const part = proposalFrom('You learn two Wizard cantrips.', answer('cantrip_choice', [2], ['wizard']), []);
    expect(part!.choice).not.toHaveProperty('change');
  });
});

describe('"no effect" on a sentence that may give a use or an action', () => {
  it.each([
    'Once you use it, you can\'t do so again until you finish a Long Rest.',
    'You can take the Dash action as a Bonus Action.',
    'You gain that many Temporary Hit Points.',
    'You can spend 1 point to do it.',
    'You can use it a number of times equal to your bonus.',
    'You can take a Reaction to add your bonus.',
  ])('is not proposed: %s', (sentence) => {
    expect(proposalFrom(sentence, answer('none'), [])).toBeUndefined();
  });
});

describe('a sentence the model has no kind for', () => {
  it('can be answered "other", which proposes nothing', () => {
    expect(SUGGEST_SCHEMA.properties.kind.enum).toContain('other');
    expect(proposalFrom('You know an old song.', answer('other'), [])).toBeUndefined();
  });
});
