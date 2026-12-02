// Property-based fuzzing (fast-check) of the parsers that read untrusted input:
// house files, package manifests, the stored house list, element references and
// version ranges. Whatever arrives, they must either return a value or reject it
// with their own validation error, never crash with a TypeError or hang.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parseHouse, HouseValidationError } from "./validate.ts";
import {
  PackageValidationError,
  parseElementRef,
  parsePackageManifest,
  satisfiesVersion,
} from "./package.ts";
import { parseHomeIndex } from "./homes.ts";

const runs = { numRuns: 500 };

/** Any JSON value, including the shapes the parsers look for at the top level. */
const json = fc.oneof(
  fc.jsonValue(),
  fc.dictionary(
    fc.constantFrom("schema", "building", "apartment", "household", "id", "homes", "active"),
    fc.jsonValue(),
  ),
);

/** Runs `parse` and returns the error it threw, or undefined. */
function thrown(parse: () => unknown): unknown {
  try {
    parse();
    return undefined;
  } catch (error) {
    return error;
  }
}

describe("fuzzing of untrusted input", () => {
  it("parseHouse rejects only with HouseValidationError", () => {
    fc.assert(
      fc.property(json, (input) => {
        const error = thrown(() => parseHouse(input));
        expect(error === undefined || error instanceof HouseValidationError).toBe(true);
      }),
      runs,
    );
  });

  it("parsePackageManifest rejects only with PackageValidationError", () => {
    fc.assert(
      fc.property(json, (input) => {
        const error = thrown(() => parsePackageManifest(input));
        expect(error === undefined || error instanceof PackageValidationError).toBe(true);
      }),
      runs,
    );
  });

  it("parseHomeIndex never throws and keeps ids unique", () => {
    fc.assert(
      fc.property(json, (input) => {
        const index = parseHomeIndex(input);
        const ids = index.homes.map((h) => h.id);
        expect(new Set(ids).size).toBe(ids.length);
      }),
      runs,
    );
  });

  it("parseElementRef and satisfiesVersion accept any string", () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), (a, b) => {
        const ref = parseElementRef(`${a}:${b}`);
        if (ref) expect(`${ref.packageId}:${ref.key}`).toBe(`${a}:${b}`);
        expect(typeof satisfiesVersion(a, b)).toBe("boolean");
      }),
      runs,
    );
  });
});
