import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { assert, integer, property } from "fast-check";
import {
  canonicalBytes,
  canonicalize,
  canonicalSha256,
  deriveAttemptSeed,
  GENERATOR_VERSION,
  generateInvestigation,
  sha256Hex,
} from "../src/index";
import { manoirPack } from "./fixtures/manoir";

const rawRuns = process.env.GATE_PROP_RUNS;
const parsedRuns = rawRuns === undefined ? 10000 : Number.parseInt(rawRuns, 10);
const RUNS = Number.isFinite(parsedRuns) && parsedRuns > 0 ? parsedRuns : 10000;

function nodeSha256(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

describe("sérialisation canonique et sha256", () => {
  test("trie les clés, garde l'ordre des tableaux et normalise -0", () => {
    expect(canonicalize({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
    expect(canonicalize([3, 1, 2])).toBe("[3,1,2]");
    expect(canonicalize(-0)).toBe("0");
    expect(canonicalize({ z: null, a: true, m: "été" })).toBe('{"a":true,"m":"été","z":null}');
  });

  test("rejette les flottants, non-finis, undefined et bigint", () => {
    expect(() => canonicalize(1.5)).toThrow();
    expect(() => canonicalize(Number.NaN)).toThrow();
    expect(() => canonicalize(Number.POSITIVE_INFINITY)).toThrow();
    expect(() => canonicalize(undefined)).toThrow();
    expect(() => canonicalize({ a: undefined })).toThrow();
    expect(() => canonicalize(1n)).toThrow();
  });

  test("encode UTF-8 manuellement, y compris accents et paires de substitution", () => {
    expect([...canonicalBytes("é")]).toEqual([0x22, 0xc3, 0xa9, 0x22]);
    expect([...canonicalBytes("😀")]).toEqual([0x22, 0xf0, 0x9f, 0x98, 0x80, 0x22]);
    const sample = { texte: "Amélie — été", liste: [1, 2, 3] };
    const expected = new TextEncoder().encode(canonicalize(sample));
    expect([...canonicalBytes(sample)]).toEqual([...expected]);
  });

  test("sha256 pur correspond à node:crypto", () => {
    const encoder = new TextEncoder();
    expect(sha256Hex(encoder.encode(""))).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
    expect(sha256Hex(encoder.encode("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(sha256Hex(encoder.encode("éàç"))).toBe(nodeSha256("éàç"));
    const sample = { b: [1, 2], a: "é" };
    expect(canonicalSha256(sample)).toBe(nodeSha256(canonicalize(sample)));
  });
});

describe("reproductibilité", () => {
  test("même triplet (seed, contentVersion, generatorVersion) → même cas bit pour bit", () => {
    assert(
      property(integer({ min: 0, max: 2_147_483_647 }), (seedNumber) => {
        const seed = `enquete-${seedNumber}`;
        const first = generateInvestigation(seed, manoirPack);
        const second = generateInvestigation(seed, manoirPack);
        const firstCanonical = canonicalize(first);
        const secondCanonical = canonicalize(second);
        if (firstCanonical !== secondCanonical) {
          throw new Error(`sérialisation divergente pour ${seed}`);
        }
        const firstHash = canonicalSha256(first);
        const secondHash = canonicalSha256(second);
        if (firstHash !== secondHash) {
          throw new Error(`sha256 divergent pour ${seed}`);
        }
        if (nodeSha256(firstCanonical) !== firstHash) {
          throw new Error(`sha256 indépendant divergent pour ${seed}`);
        }
        if (first.seed !== seed) {
          throw new Error(`seed altérée pour ${seed}`);
        }
        if (first.generatorVersion !== GENERATOR_VERSION) {
          throw new Error(`version de générateur altérée pour ${seed}`);
        }
      }),
      { numRuns: RUNS, seed: 20261230 },
    );
  }, 120_000);

  test("changer seed, contentVersion ou generatorVersion change l'identité", () => {
    const first = generateInvestigation("graine-a", manoirPack);
    const second = generateInvestigation("graine-b", manoirPack);
    expect(first.seed).toBe("graine-a");
    expect(second.seed).toBe("graine-b");
    expect(canonicalSha256(first)).not.toBe(canonicalSha256(second));

    const otherContentPack = { ...manoirPack, contentVersion: "2.0.0" };
    const otherContent = generateInvestigation("graine-a", otherContentPack);
    expect(otherContent.contentVersion).toBe("2.0.0");
    expect(canonicalSha256(otherContent)).not.toBe(canonicalSha256(first));

    const baseline = deriveAttemptSeed(
      "graine-a",
      manoirPack.themeId,
      manoirPack.contentVersion,
      GENERATOR_VERSION,
      0,
    );
    const otherVersion = deriveAttemptSeed(
      "graine-a",
      manoirPack.themeId,
      manoirPack.contentVersion,
      "9.9.9",
      0,
    );
    expect(otherVersion).not.toBe(baseline);
    expect(first.generatorVersion).toBe(GENERATOR_VERSION);
  });
});
