import { installRandomUUID, uuidV4 } from './randomUUID';

const zeros = (bytes: Uint8Array) => bytes.fill(0);

describe('uuidV4', () => {
  it('formats 16 random bytes as a version 4 uuid', () => {
    expect(uuidV4(new Uint8Array(16))).toBe('00000000-0000-4000-8000-000000000000');
    expect(uuidV4(new Uint8Array(16).fill(255))).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
  });
});

describe('installRandomUUID', () => {
  it('fills a missing randomUUID from getRandomValues', () => {
    const crypto: Parameters<typeof installRandomUUID>[0] = { getRandomValues: zeros };
    installRandomUUID(crypto);
    expect(crypto.randomUUID?.()).toBe('00000000-0000-4000-8000-000000000000');
  });

  it('leaves an existing randomUUID alone', () => {
    const randomUUID = () => 'native';
    const crypto = { getRandomValues: zeros, randomUUID };
    installRandomUUID(crypto);
    expect(crypto.randomUUID).toBe(randomUUID);
  });
});
