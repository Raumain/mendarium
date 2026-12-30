/**
 * PRNG 32 bits pur et déterministe, sans flottant ni API runtime.
 * Le mélange est mulberry32 ; les graines de chaîne passent par FNV-1a.
 */
export function fnv1a32(input: string): number {
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function splitmix32(value: number): number {
  let state = (value + 0x9e3779b9) >>> 0;
  state = Math.imul(state ^ (state >>> 16), 0x21f0aaad) >>> 0;
  state = Math.imul(state ^ (state >>> 15), 0x735a2d97) >>> 0;
  return (state ^ (state >>> 15)) >>> 0;
}

export class Prng {
  private state: number;

  constructor(seed: number) {
    this.state = splitmix32(seed >>> 0);
  }

  nextUint32(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let value = this.state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return (value ^ (value >>> 14)) >>> 0;
  }

  /** Entier inclusif dans [min, max]. */
  int(min: number, max: number): number {
    if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) {
      throw new Error("bornes invalides pour int");
    }
    const range = max - min + 1;
    return min + (this.nextUint32() % range);
  }

  bool(): boolean {
    return (this.nextUint32() & 1) === 1;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) {
      throw new Error("pick sur un tableau vide");
    }
    const item = items[this.int(0, items.length - 1)];
    if (item === undefined) {
      throw new Error("élément introuvable");
    }
    return item;
  }

  shuffle<T>(items: readonly T[]): T[] {
    const copy = [...items];
    for (let index = copy.length - 1; index > 0; index -= 1) {
      const other = this.int(0, index);
      const currentValue = copy[index];
      const otherValue = copy[other];
      if (currentValue !== undefined && otherValue !== undefined) {
        copy[index] = otherValue;
        copy[other] = currentValue;
      }
    }
    return copy;
  }
}
