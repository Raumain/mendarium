import { sha256Hex } from "./sha256";

function writeCanonical(value: unknown): string {
  if (value === null) {
    return "null";
  }
  const kind = typeof value;
  if (kind === "boolean") {
    return value ? "true" : "false";
  }
  if (kind === "string") {
    const quoted = JSON.stringify(value);
    if (quoted === undefined) {
      throw new Error("chaîne non sérialisable");
    }
    return quoted;
  }
  if (kind === "number") {
    if (typeof value !== "number" || !Number.isSafeInteger(value)) {
      throw new Error("valeur numérique non entière interdite en sérialisation canonique");
    }
    return String(value === 0 ? 0 : value);
  }
  if (kind === "bigint" || kind === "undefined" || kind === "function" || kind === "symbol") {
    throw new Error(`valeur ${kind} interdite en sérialisation canonique`);
  }
  if (Array.isArray(value)) {
    const parts: string[] = [];
    for (let index = 0; index < value.length; index += 1) {
      parts.push(writeCanonical(value[index]));
    }
    return `[${parts.join(",")}]`;
  }
  if (kind === "object") {
    const prototype: unknown = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new Error("objet non canonisable");
    }
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    const parts: string[] = [];
    for (const key of keys) {
      const quotedKey = JSON.stringify(key);
      if (quotedKey === undefined) {
        throw new Error("clé non sérialisable");
      }
      parts.push(`${quotedKey}:${writeCanonical(record[key])}`);
    }
    return `{${parts.join(",")}}`;
  }
  throw new Error("valeur non sérialisable");
}

export function canonicalize(value: unknown): string {
  return writeCanonical(value);
}

function utf8Encode(input: string): Uint8Array {
  const bytes: number[] = [];
  for (let index = 0; index < input.length; index += 1) {
    const codeUnit = input.charCodeAt(index);
    let codePoint: number;
    if (codeUnit >= 0xd800 && codeUnit <= 0xdbff) {
      const next = index + 1 < input.length ? input.charCodeAt(index + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        codePoint = 0x10000 + ((codeUnit - 0xd800) << 10) + (next - 0xdc00);
        index += 1;
      } else {
        codePoint = 0xfffd;
      }
    } else if (codeUnit >= 0xdc00 && codeUnit <= 0xdfff) {
      codePoint = 0xfffd;
    } else {
      codePoint = codeUnit;
    }
    if (codePoint <= 0x7f) {
      bytes.push(codePoint);
    } else if (codePoint <= 0x7ff) {
      bytes.push(0xc0 | (codePoint >> 6));
      bytes.push(0x80 | (codePoint & 0x3f));
    } else if (codePoint <= 0xffff) {
      bytes.push(0xe0 | (codePoint >> 12));
      bytes.push(0x80 | ((codePoint >> 6) & 0x3f));
      bytes.push(0x80 | (codePoint & 0x3f));
    } else {
      bytes.push(0xf0 | (codePoint >> 18));
      bytes.push(0x80 | ((codePoint >> 12) & 0x3f));
      bytes.push(0x80 | ((codePoint >> 6) & 0x3f));
      bytes.push(0x80 | (codePoint & 0x3f));
    }
  }
  return new Uint8Array(bytes);
}

export function canonicalBytes(value: unknown): Uint8Array {
  return utf8Encode(canonicalize(value));
}

export function canonicalSha256(value: unknown): string {
  return sha256Hex(canonicalBytes(value));
}
