import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ImportNotificationService as Service } from './import-notification.service';

const state = vi.hoisted(() => ({ native: true }));

const plugin = vi.hoisted(() => ({
  start: vi.fn(async () => undefined),
  update: vi.fn(async () => undefined),
  finish: vi.fn(async () => undefined),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => state.native },
  registerPlugin: () => plugin,
}));

/** A fresh class per test: the plugin is resolved at import time, and another
 *  spec in the same worker can leave the real module in the registry. The
 *  locale token has to come from the same registry, or the injector falls back
 *  to the real catalogue. */
async function create(): Promise<Service> {
  vi.resetModules();
  const { LocaleService: Catalog } = await import('@/locale/locale.service');
  const { ImportNotificationService } = await import('./import-notification.service');
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      ImportNotificationService,
      { provide: Catalog, useValue: { t: ({ key }: { key: string }) => key } },
    ],
  });
  return TestBed.inject(ImportNotificationService);
}

describe('ImportNotificationService', () => {
  beforeEach(() => {
    state.native = true;
    vi.clearAllMocks();
  });

  it('starts once, then moves the same notification', async () => {
    const service = await create();

    service.report('Vocabulary', 6);
    service.report('Origins', 12);

    expect(plugin.start).toHaveBeenCalledTimes(1);
    expect(plugin.start).toHaveBeenCalledWith({
      title: 'import.notify.title',
      text: 'Vocabulary',
      percent: 6,
    });
    expect(plugin.update).toHaveBeenCalledWith({ text: 'Origins', percent: 12 });
  });

  it('does not rewrite a frame the shade already shows', async () => {
    const service = await create();

    service.report('Vocabulary', 6);
    service.report('Vocabulary', 6);

    expect(plugin.update).not.toHaveBeenCalled();
  });

  it('finishes the notification it started, once', async () => {
    const service = await create();

    service.report('Vocabulary', 6);
    service.finish();
    service.finish();

    expect(plugin.finish).toHaveBeenCalledTimes(1);
    expect(plugin.finish).toHaveBeenCalledWith({ text: 'import.notify.done' });
  });

  it('says the import failed rather than claim content it does not have', async () => {
    const service = await create();

    service.report('Vocabulary', 6);
    service.finish(true);

    expect(plugin.finish).toHaveBeenCalledWith({ text: 'import.notify.failed' });
  });

  it('needs no notification on a platform without one', async () => {
    state.native = false;
    const service = await create();

    service.report('Vocabulary', 6);
    service.finish();

    expect(plugin.start).not.toHaveBeenCalled();
    expect(plugin.finish).not.toHaveBeenCalled();
  });

  it('keeps the import alive when the notification plugin fails', async () => {
    plugin.start.mockRejectedValueOnce(new Error('foreground service refused'));
    const service = await create();

    service.report('Vocabulary', 6);
    await new Promise((resolve) => setTimeout(resolve));

    expect(plugin.start).toHaveBeenCalledTimes(1);
  });
});
