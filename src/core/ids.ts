/** Random ids that also work outside secure contexts (e.g. a phone on the dev server's LAN address). */
function randomHex(bytes: number): string {
  const buf = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function newRoundId(): string {
  return globalThis.crypto.randomUUID?.() ?? randomHex(16);
}

/** 8 characters, used in sync file names. */
export function newDeviceId(): string {
  return randomHex(4);
}
