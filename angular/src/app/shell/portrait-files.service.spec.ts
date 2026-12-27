import { TestBed } from '@angular/core/testing';

import { PortraitFilesService } from './portrait-files.service';

describe('PortraitFilesService', () => {
  beforeEach(() => {
    localStorage.setItem('ember-codex.ui-locale', 'en');
  });

  afterEach(() => {
    delete window.electronAPI;
    localStorage.clear();
  });

  it('asks the desktop picker in the interface language', async () => {
    const pickPortrait = vi.fn(async () => 'data:image/jpeg;base64,AAAA');
    window.electronAPI = {
      rendererReady: () => undefined,
      database: {} as never,
      jsonFiles: { openJson: async () => null, saveJson: async () => false },
      rulebook: {} as never,
      portraitFiles: { pickPortrait },
    };

    const src = await TestBed.inject(PortraitFilesService).pickPortrait();

    expect(src).toBe('data:image/jpeg;base64,AAAA');
    expect(pickPortrait).toHaveBeenCalledWith('en');
  });

  it('refuses outside the desktop app', async () => {
    await expect(TestBed.inject(PortraitFilesService).pickPortrait()).rejects.toThrow();
  });
});
