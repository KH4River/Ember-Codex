interface RandomSource {
  getRandomValues(bytes: Uint8Array): Uint8Array;
  randomUUID?: () => string;
}

export function uuidV4(bytes: Uint8Array): string {
  const versioned = Uint8Array.from(bytes);
  versioned[6] = (versioned[6] & 0x0f) | 0x40;
  versioned[8] = (versioned[8] & 0x3f) | 0x80;
  const hex = Array.from(versioned, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}

/** Hermes has no crypto.randomUUID, which shared/ uses for identifiers. */
export function installRandomUUID(crypto: RandomSource): void {
  crypto.randomUUID ??= () => uuidV4(crypto.getRandomValues(new Uint8Array(16)));
}
