import { describe, expect, it, vi } from 'vitest';

import type { MessageRef } from '../i18n/messages';
import { createImportNotification } from './importNotification';

function setup() {
  const shade = {
    start: vi.fn(async () => undefined),
    update: vi.fn(async () => undefined),
    finish: vi.fn(async () => undefined),
  };
  const t = ({ key }: MessageRef) => key;
  return { shade, notification: createImportNotification(shade, t) };
}

const frame = { phase: 'Origins', percent: 12, rowsWritten: 0 };

describe('the import notification', () => {
  it('follows a job to its end', async () => {
    const { shade, notification } = setup();

    const result = await notification.during(
      async (report) => {
        report(frame);
        return 'ok';
      },
      (outcome) => outcome === 'ok',
    );

    expect(result).toBe('ok');
    expect(shade.start).toHaveBeenCalledWith({
      title: 'import.notify.title',
      text: 'Origins',
      percent: 12,
    });
    expect(shade.finish).toHaveBeenCalledWith({ text: 'import.notify.done' });
  });

  it('says a refused job failed', async () => {
    const { shade, notification } = setup();

    await notification.during(
      async (report) => {
        report(frame);
        return 'invalid';
      },
      (outcome) => outcome === 'ok',
    );

    expect(shade.finish).toHaveBeenCalledWith({ text: 'import.notify.failed' });
  });

  it('says a thrown job failed and passes the error on', async () => {
    const { shade, notification } = setup();

    const job = notification.during(
      async (report) => {
        report(frame);
        throw new Error('disk full');
      },
      () => true,
    );

    await expect(job).rejects.toThrow('disk full');
    expect(shade.finish).toHaveBeenCalledWith({ text: 'import.notify.failed' });
  });

  it('shows nothing for a job that reports no progress', async () => {
    const { shade, notification } = setup();

    await notification.during(
      async () => 'ok',
      () => true,
    );

    expect(shade.start).not.toHaveBeenCalled();
    expect(shade.finish).not.toHaveBeenCalled();
  });
});
