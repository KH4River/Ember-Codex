import { describe, expect, it, vi } from 'vitest';

import type { RollPreferences } from '../models/Advantage';
import type { AppSettings } from '../models/AppSettings';
import { createRollDefaults, defaultPreference } from './rollDefaults';

function fakeApi(rollPreferences?: RollPreferences) {
  return {
    getSettings: vi.fn(async (): Promise<AppSettings> => {
      return { uiLocale: 'en', uiScheme: 'dark', uiAccent: 'ember', rollPreferences };
    }),
    setRollPreference: vi.fn(async (): Promise<void> => undefined),
  };
}

describe('the app roll defaults', () => {
  it('never asks for advantage where nothing is stored', () => {
    expect(defaultPreference({}, 'save')).toBe('never');
    expect(defaultPreference({ save: 'ask' }, 'save')).toBe('ask');
  });

  it('takes the stored habits, and none when there are none', async () => {
    const stored = createRollDefaults(fakeApi({ save: 'ask' }));
    await stored.load();
    expect(stored.state()).toEqual({ save: 'ask' });

    const empty = createRollDefaults(fakeApi());
    await empty.load();
    expect(empty.state()).toEqual({});
  });

  it('shows a choice at once and stores it', async () => {
    const api = fakeApi();
    const defaults = createRollDefaults(api);
    const listener = vi.fn();
    defaults.subscribe(listener);

    const written = defaults.choose('initiative', 'always');

    expect(defaults.state()).toEqual({ initiative: 'always' });
    expect(listener).toHaveBeenCalled();
    await written;
    expect(api.setRollPreference).toHaveBeenCalledWith('initiative', 'always');
  });

  it('goes back to the stored value when the write fails', async () => {
    const api = fakeApi({ save: 'ask' });
    api.setRollPreference.mockRejectedValueOnce(new Error('disk full'));
    const defaults = createRollDefaults(api);
    await defaults.load();

    await defaults.choose('save', 'always');

    expect(defaults.state()).toEqual({ save: 'ask' });
  });

  it('keeps a later choice when an earlier write fails', async () => {
    const api = fakeApi({ save: 'ask' });
    api.setRollPreference.mockRejectedValueOnce(new Error('disk full'));
    const defaults = createRollDefaults(api);
    await defaults.load();

    const first = defaults.choose('save', 'always');
    const second = defaults.choose('save', 'never');
    await Promise.all([first, second]);

    expect(defaults.state()).toEqual({ save: 'never' });
  });
});
