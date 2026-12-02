import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';

import { DatabaseService } from '../shell/database.service';

import { BootService } from './boot.service';

interface Deferred {
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: Error) => void;
}

function deferred(): Deferred {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((finish, fail) => {
    resolve = finish;
    reject = fail;
  });
  return { promise, resolve, reject };
}

describe('BootService', () => {
  let preparation: Deferred;
  let prepare: ReturnType<typeof vi.fn>;
  let seedProgress: ReturnType<typeof signal<{ rowsWritten: number }>>;
  let service: BootService;

  beforeEach(() => {
    preparation = deferred();
    prepare = vi.fn(() => preparation.promise);
    seedProgress = signal({ rowsWritten: 0 });
    TestBed.configureTestingModule({
      providers: [
        BootService,
        {
          provide: DatabaseService,
          useValue: {
            prepare,
            sqliteVersion: vi.fn(async () => '3.0.0'),
            seedProgress,
          },
        },
      ],
    });
    service = TestBed.inject(BootService);
  });

  it('stays preparing while the seed promise is pending', () => {
    void service.start();

    expect(prepare).toHaveBeenCalledTimes(1);
    expect(service.status()).toBe('preparing');
    expect(service.error()).toBeNull();
  });

  it('reports rows only while the seed is running', async () => {
    void service.start();
    seedProgress.set({ rowsWritten: 240 });

    expect(service.rowsWritten()).toBe(240);

    preparation.resolve();
    await service.start();
    expect(service.status()).toBe('ready');
  });

  it('becomes ready when the seed resolves', async () => {
    preparation.resolve();
    await service.start();

    expect(service.status()).toBe('ready');
    expect(service.error()).toBeNull();
  });

  it('reports the failure and stays readably blocked when the seed rejects', async () => {
    preparation.reject(new Error('disk is full'));
    await service.start();

    expect(service.status()).toBe('failed');
    expect(service.error()).toBe('disk is full');
  });

  it('starts the seed once, however many times the app asks', async () => {
    void service.start();
    void service.start();
    preparation.resolve();
    await service.start();

    expect(prepare).toHaveBeenCalledTimes(1);
  });
});
