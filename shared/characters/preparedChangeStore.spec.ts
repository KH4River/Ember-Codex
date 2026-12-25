import { describe, expect, it, vi } from 'vitest';

import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { Character, ClassChoice, ClassOptions } from '../models/Character';
import { emptyCharacter } from './emptyCharacter';
import { createPreparedChangeStore } from './preparedChangeStore';

const t = (message: MessageRef): string => translate(EN, message);

const row = (spell: string, prepared = true) => ({
  spell,
  class: 'test/cleric',
  prepared,
  inSpellbook: false,
});

const character: Character = {
  ...emptyCharacter('u'),
  classes: [
    { class: 'test/fighter', level: 1, subclass: null },
    { class: 'test/cleric', level: 1, subclass: null },
  ],
  spells: [row('test/bless')],
};

const cleric = {
  ref: 'test/cleric',
  name: 'Cleric',
  subclasses: [],
  cantripCounts: [],
  preparedCounts: [{ level: 1, maxPrepared: 1 }],
  spellSlots: [{ level: 1, slotLevel: 1, count: 2 }],
  features: [],
  preparedChange: 'long_rest_any',
} as unknown as ClassChoice;

const fighter = { ...cleric, ref: 'test/fighter', name: 'Fighter', preparedChange: null };

function api(stored: Character | null = character) {
  return {
    load: async () => stored,
    listClasses: async () => [fighter, cleric],
    listClassOptions: async () => ({ feats: [], weapons: [], spells: [] }) as ClassOptions,
    save: vi.fn(async (next: Character) => next.uuid),
  };
}

describe('the prepared spells store', () => {
  it('opens on the class that changes its spells and saves the change once', async () => {
    const database = api();
    const store = createPreparedChangeStore(database, 'u', t);
    await store.load();
    expect(store.view()?.classChoice.ref).toBe('test/cleric');

    store.setSpells({ cantrips: [], spells: [row('test/cure')] });
    expect(await store.save()).toBe('u');
    expect(database.save).toHaveBeenCalledWith({ ...character, spells: [row('test/cure')] });
    expect(await store.save()).toBeNull();
    expect(database.save).toHaveBeenCalledTimes(1);
  });

  it('writes nothing when nothing changed', async () => {
    const database = api();
    const store = createPreparedChangeStore(database, 'u', t);
    await store.load();
    expect(await store.save()).toBeNull();
    expect(database.save).not.toHaveBeenCalled();
  });

  it('says when the character is missing', async () => {
    const store = createPreparedChangeStore(api(null), 'u', t);
    await store.load();
    expect(store.state().failure).toEqual({ kind: 'missing' });
  });
});
