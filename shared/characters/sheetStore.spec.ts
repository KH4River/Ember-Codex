import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setTempHp, withHealing } from './sheetHp';
import type { SheetCombatSave, SheetData } from '../models/Sheet';
import type { Character } from '../models/Character';
import { characterFixture } from '../testing/character-fixture';
import { concentrating, sheetWith, spell } from '../testing/sheet-fixture';
import { createSheetStore, failureText } from './sheetStore';

const fakeApi = (sheet: SheetData | null = sheetWith()) => {
  const saves: SheetCombatSave[] = [];
  const characters: Character[] = [];
  return {
    saves,
    characters,
    failNext: false,
    async loadSheet() {
      return sheet;
    },
    async getSettings() {
      return {
        uiLocale: 'en' as const,
        uiScheme: 'dark' as const,
        uiAccent: 'ember' as const,
        rollPreferences: { initiative: 'ask' as const },
      };
    },
    async loadCharacter() {
      return characterFixture;
    },
    async saveCharacter(character: Character) {
      characters.push(character);
      return character.uuid;
    },
    async saveCombatState(_uuid: string, state: SheetCombatSave) {
      if (this.failNext) {
        this.failNext = false;
        throw new Error('disk full');
      }
      saves.push(state);
    },
  };
};

const opened = async (api = fakeApi()) => {
  const store = createSheetStore(api, 'test-uuid');
  await store.load();
  return { api, store };
};

const hurt = (sheet: SheetData): SheetData => ({
  ...sheet,
  character: {
    ...sheet.character,
    hp: { ...sheet.character.hp, current: sheet.character.hp.current - 1 },
  },
});

const english = (message: MessageRef): string => translate(EN, message);

describe('sheet store', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('loads the sheet and the app roll preferences', async () => {
    const { store } = await opened();
    expect(store.state().sheet?.character.hp.current).toBe(10);
    expect(store.state().defaults).toEqual({ initiative: 'ask' });
    expect(store.state().failure).toBeNull();
  });

  it('stores a new portrait on the character and loads the sheet again', async () => {
    const { api, store } = await opened();
    const image = { src: 'file:///portraits/test.jpg', altText: null };

    await store.setPortrait(image);

    expect(api.characters).toHaveLength(1);
    expect(api.characters[0].image).toEqual(image);
    expect(store.state().sheet).not.toBeNull();
  });

  it('writes the unsaved changes before it stores the portrait', async () => {
    const { api, store } = await opened();
    store.update(hurt);

    await store.setPortrait({ src: 'file:///portraits/test.jpg', altText: null });

    expect(api.saves).toHaveLength(1);
  });

  it('makes one save of the last state after many updates', async () => {
    const { api, store } = await opened();
    store.update(hurt);
    store.update(hurt);
    store.update(hurt);
    expect(store.state().sheet?.character.hp.current).toBe(7);
    await vi.advanceTimersByTimeAsync(399);
    expect(api.saves).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(api.saves.map((save) => save.hp.current)).toEqual([7]);
  });

  it('saves nothing for a change that changes nothing', async () => {
    const { api, store } = await opened();
    store.update((sheet) => sheet);
    await vi.advanceTimersByTimeAsync(500);
    expect(api.saves).toHaveLength(0);
  });

  it('flushes before the timer and does not save again after', async () => {
    const { api, store } = await opened();
    store.update((sheet) => setTempHp(sheet, 5));
    await store.flush();
    expect(api.saves.map((save) => save.hp.temp)).toEqual([5]);
    await vi.advanceTimersByTimeAsync(500);
    await store.flush();
    expect(api.saves).toHaveLength(1);
  });

  it('keeps a failed save, says so, and saves it with the next change', async () => {
    const { api, store } = await opened();
    api.failNext = true;
    store.update(hurt);
    await vi.advanceTimersByTimeAsync(400);
    expect(store.state().failure).toEqual({ kind: 'error', message: 'disk full' });
    store.update((sheet) => setTempHp(sheet, 2));
    await vi.advanceTimersByTimeAsync(400);
    expect(store.state().failure).toBeNull();
    expect(api.saves.map((save) => [save.hp.current, save.hp.temp])).toEqual([[9, 2]]);
  });

  it('tries a failed save again on flush', async () => {
    const { api, store } = await opened();
    api.failNext = true;
    store.update(hurt);
    await store.flush();
    await store.flush();
    expect(api.saves.map((save) => save.hp.current)).toEqual([9]);
  });

  it('drops a failed save that a newer one has overtaken', async () => {
    const api = fakeApi();
    const calls: { state: SheetCombatSave; done: () => void; fail: () => void }[] = [];
    api.saveCombatState = (_uuid: string, state: SheetCombatSave) =>
      new Promise<void>((done, reject) => {
        calls.push({ state, done, fail: () => reject(new Error('disk full')) });
      });
    const { store } = await opened(api);

    store.update(hurt);
    await vi.advanceTimersByTimeAsync(400);
    store.update(hurt);
    await vi.advanceTimersByTimeAsync(400);
    calls[0]?.fail();
    calls[1]?.done();
    await vi.advanceTimersByTimeAsync(0);
    void store.flush();

    expect(calls.map((call) => call.state.hp.current)).toEqual([9, 8]);
    expect(store.state().failure).toBeNull();
  });

  it('keeps a newer failure when an older save succeeds late', async () => {
    const api = fakeApi();
    let finish = (): void => {};
    let calls = 0;
    api.saveCombatState = (): Promise<void> => {
      calls++;
      if (calls === 1) return new Promise((resolve) => (finish = resolve));
      return Promise.reject(new Error('disk full'));
    };
    const { store } = await opened(api);
    store.update(hurt);
    const older = store.flush();
    store.update(hurt);
    await store.flush();
    finish();
    await older;
    expect(store.state().failure).toEqual({ kind: 'error', message: 'disk full' });
  });

  it('leaves no sheet and a failure for a missing character', async () => {
    const { store } = await opened(fakeApi(null));
    expect(store.state().sheet).toBeNull();
    expect(store.state().failure).toEqual({ kind: 'missing' });
  });

  it('gives no message for a failure that is not an Error', async () => {
    const api = fakeApi();
    api.saveCombatState = async () => Promise.reject('nope');
    const { store } = await opened(api);
    store.update(hurt);
    await store.flush();
    expect(store.state().failure).toEqual({ kind: 'error', message: null });
  });

  it('clears a failed load when it is tried again', async () => {
    const api = fakeApi();
    const loadSheet = api.loadSheet;
    api.loadSheet = async () => Promise.reject(new Error('locked'));
    const { store } = await opened(api);
    expect(store.state().failure).toEqual({ kind: 'error', message: 'locked' });
    api.loadSheet = loadSheet;
    await store.load();
    expect(store.state().failure).toBeNull();
    expect(store.state().sheet).not.toBeNull();
  });

  it('gives a concentration with no round count one, and saves it', async () => {
    const api = fakeApi(
      sheetWith({
        spells: [spell({ ref: 'test/spell', durationRounds: 10 })],
        concentration: { ...concentrating('Bless'), spell: 'test/spell', remaining: null },
      })
    );
    await opened(api);
    await vi.advanceTimersByTimeAsync(400);
    expect(api.saves[0]?.concentration?.remaining).toBe(10);
  });

  it('remembers the spent riders when the sheet is opened again', async () => {
    const { api, store } = await opened();
    store.spend({ turn: new Set(), rest: new Set([2]) });

    expect(createSheetStore(api, 'test-uuid').state().spent.rest.has(2)).toBe(true);
    expect(createSheetStore(api, 'other-uuid').state().spent.rest.size).toBe(0);
  });

  it('keeps the spent riders and tells subscribers', async () => {
    const { store } = await opened();
    const heard = vi.fn();
    const stop = store.subscribe(heard);
    const before = store.state();
    store.spend({ turn: new Set([1]), rest: new Set() });
    expect(store.state()).not.toBe(before);
    expect(store.state().spent.turn.has(1)).toBe(true);
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    store.update((sheet) => withHealing(sheet, 1));
    expect(heard).toHaveBeenCalledTimes(1);
  });
});

describe('failureText', () => {
  it('names the missing character', () => {
    expect(failureText({ kind: 'missing' }, 'abc', english)).toBe(
      english({ key: 'sheet.noCharacter', values: { uuid: 'abc' } })
    );
  });

  it('gives what was thrown, else that the sheet could not be saved', () => {
    expect(failureText({ kind: 'error', message: 'disk full' }, 'abc', english)).toBe('disk full');
    expect(failureText({ kind: 'error', message: null }, 'abc', english)).toBe(
      english({ key: 'error.saveSheet' })
    );
  });
});

describe('leaving a sheet', () => {
  const t = (message: MessageRef) => translate(EN, message);

  it('says nothing when the last write lands', async () => {
    const { api, store } = await opened();
    store.update(hurt);

    expect(await store.close(t)).toBeNull();
    expect(api.saves).toHaveLength(1);
  });

  it('says whose changes were lost when the last write fails', async () => {
    const { api, store } = await opened();
    store.update(hurt);
    api.failNext = true;
    const { name } = store.state().sheet!.character;

    expect(await store.close(t)).toBe(`The last changes to ${name} were not saved: disk full`);
  });

  it('waits for a write already under way', async () => {
    vi.useFakeTimers();
    const { api, store } = await opened();
    store.update(hurt);
    api.failNext = true;
    vi.advanceTimersByTime(400);

    expect(await store.close(t)).toContain('disk full');
    vi.useRealTimers();
  });
});
