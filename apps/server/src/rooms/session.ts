export const ROOM_CODE_LENGTH = 5;
// 32 caractères non ambigus (sans I, O, 0 ni 1) : 5 caractères = 32^5 ≈ 33 millions de codes.
export const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const HOST_TOKEN_BYTES = 32;
export const PLAYER_TOKEN_BYTES = 32;
export const GENERATED_SEED_LENGTH = 8;

export type RandomInt = (maxExclusive: number) => number;
export type RandomBytes = (length: number) => Uint8Array;

export function secureRandomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

export function secureRandomInt(maxExclusive: number): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
    throw new RangeError(
      `maxExclusive doit être un entier strictement positif (reçu : ${maxExclusive})`,
    );
  }
  const range = 0x1_0000_0000;
  const limit = Math.floor(range / maxExclusive) * maxExclusive;
  const buffer = new Uint32Array(1);
  for (;;) {
    globalThis.crypto.getRandomValues(buffer);
    const value = buffer[0] ?? 0;
    if (value < limit) {
      return value % maxExclusive;
    }
  }
}

function pickFromAlphabet(length: number, randomInt: RandomInt): string {
  let result = "";
  for (let index = 0; index < length; index += 1) {
    const position = randomInt(ROOM_CODE_ALPHABET.length);
    const character = ROOM_CODE_ALPHABET[position];
    if (character === undefined) {
      throw new RangeError(`index de caractère hors alphabet : ${position}`);
    }
    result += character;
  }
  return result;
}

export function generateRoomCode(randomInt: RandomInt = secureRandomInt): string {
  return pickFromAlphabet(ROOM_CODE_LENGTH, randomInt);
}

export function generateHostToken(randomBytes: RandomBytes = secureRandomBytes): string {
  const bytes = randomBytes(HOST_TOKEN_BYTES);
  let token = "";
  for (const byte of bytes) {
    token += byte.toString(16).padStart(2, "0");
  }
  return token;
}

export function generatePlayerToken(randomBytes: RandomBytes = secureRandomBytes): string {
  const bytes = randomBytes(PLAYER_TOKEN_BYTES);
  let token = "";
  for (const byte of bytes) {
    token += byte.toString(16).padStart(2, "0");
  }
  return token;
}

export function generateSeed(randomInt: RandomInt = secureRandomInt): string {
  return pickFromAlphabet(GENERATED_SEED_LENGTH, randomInt);
}
