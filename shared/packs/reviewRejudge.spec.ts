import { describe, expect, it } from 'vitest';

import type { PackFeature } from '../models/ContentPack';
import type { ReviewEntry } from './review';
import { createReviewStore } from './reviewStore';

const SEES = (feet: number) => `You have Darkvision with a range of ${feet} feet.`;
const trait = (description: string, effects?: PackFeature['effects']): PackFeature =>
  ({ key: 'a-b', name: 'B', level: null, description, ...(effects && { effects }) });
const sense = (rangeFeet: number) =>
  [{ key: 'a-b-effect', name: 'B', baseValue: 0, senses: [{ kind: 'darkvision' as const, rangeFeet }] }];

function held(entry: ReviewEntry) {
  const store = createReviewStore(() => undefined);
  store.open({ name: 'A', source: { key: 'a', name: 'A', version: '1', license: null, attribution: null }, entries: [entry] });
  store.select(entry.id);
  return store;
}
const species = (): ReviewEntry => ({
  id: 'species:0', kind: 'species', page: 1, status: 'good', notes: [],
  entry: { key: 'a', name: 'A', features: [trait(SEES(60), sense(60))] },
});
const now = (store: ReturnType<typeof held>) => store.state().draft!.entries[0]!;
const effects = (store: ReturnType<typeof held>) => (now(store).entry['features'] as PackFeature[])[0]!.effects;

describe('an edit on the check screen', () => {
  it('translates a species again from the text as it now stands', () => {
    const store = held(species());
    store.setValue('features', [trait(SEES(120), sense(60))]);
    expect(effects(store)).toEqual(sense(120));
    expect(now(store).status).toBe('good');
  });

  it('keeps nothing from a sentence that can no longer be read', () => {
    const store = held(species());
    store.setValue('features', [trait('You see in the dark.', sense(60))]);
    expect(effects(store)).toBeUndefined();
    expect(now(store).status).toBe('check');
  });

  it('keeps a feat in doubt while a rule in its text is unread', () => {
    const store = held({
      id: 'feats:0', kind: 'feats', page: 1, status: 'check', entry: { key: 'a', name: 'A', description: 'You gain wngs.' },
      notes: [{ kind: 'unmapped-mechanic', field: 'description', sentence: 'You gain wngs.' }],
    });
    store.setValue('description', 'You gain wings.');
    expect(now(store).status).toBe('check');
    expect(now(store).notes.map((note) => note.sentence)).toEqual(['You gain wings.']);
  });
});

describe('an edit to an invocation', () => {
  it('reads again a spell the entry already named, and doubts another', () => {
    const cast = (name: string) => `You can cast ${name} without expending a spell slot.`;
    const store = held({
      id: 'invocations:0', kind: 'invocations', page: 1, status: 'good', notes: [],
      spells: [{ name: 'Jump', ref: 'srd-5.2.1/jump' }],
      entry: { key: 'a', name: 'A', description: cast('Jump'), freeSpells: [{ spell: 'srd-5.2.1/jump', interval: 'at_will' }] },
    });
    store.setValue('description', `${cast('Jump')} `);
    expect(now(store).entry['freeSpells']).toEqual([{ spell: 'srd-5.2.1/jump', interval: 'at_will' }]);
    store.setValue('description', cast('Levitate'));
    expect(now(store).entry['freeSpells']).toBeUndefined();
    expect(now(store).status).toBe('check');
  });
});

describe('an edit after the player answered', () => {
  it('keeps an accepted proposal while its sentence still stands', () => {
    const sentence = 'You are 5 feet quicker.';
    const store = held({
      id: 'feats:0', kind: 'feats', page: 1, status: 'check',
      notes: [{ kind: 'unmapped-mechanic', field: 'description', detail: sentence, sentence,
        proposal: { effect: { speeds: [{ kind: 'walk', speedDelta: 5 }] } } }],
      entry: { key: 'a', name: 'A', description: sentence },
    });
    store.accept(0);
    store.setValue('description', `${sentence} `);
    expect(now(store).status).toBe('good');
    expect(now(store).entry['effects']).toHaveLength(1);
    store.setValue('description', 'You are 10 feet quicker.');
    expect(now(store).status).toBe('check');
    expect(now(store).entry['effects']).toBeUndefined();
  });

  it('reads a metamagic again when its price changes', () => {
    const text = 'When you cast a spell that has a casting time of an action, you can spend 2 Sorcery Points to change '
      + 'the casting time to a Bonus Action for this casting.';
    const store = held({
      id: 'metamagics:0', kind: 'metamagics', page: 1, status: 'check',
      notes: [{ kind: 'unmapped-mechanic', field: 'description', detail: text, sentence: text }],
      entry: { key: 'a', name: 'A', description: text, cost: 1 },
    });
    store.setValue('cost', 2);
    expect(now(store).status).toBe('good');
    expect(now(store).entry['effect']).toEqual({ activation: 'bonus_action' });
  });
});
