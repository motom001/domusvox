import { describe, expect, it } from "vitest";
import { base32Decode, base32Encode, checkTotp, hotp, otpauthUri, totpStep } from "./totp.ts";

const RFC_SECRET = Buffer.from("12345678901234567890");

describe("codes from an authenticator app (#683)", () => {
  it("matches the test values of RFC 6238 (last six digits)", () => {
    expect(hotp(RFC_SECRET, totpStep(59_000))).toBe("287082");
    expect(hotp(RFC_SECRET, totpStep(1_111_111_109_000))).toBe("081804");
    expect(hotp(RFC_SECRET, totpStep(2_000_000_000_000))).toBe("279037");
  });

  it("encodes and decodes Base32 both ways", () => {
    const secret = base32Encode(RFC_SECRET);
    expect(secret).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(base32Decode(secret.toLowerCase().replace(/(.{4})/gu, "$1 "))).toEqual(RFC_SECRET);
    expect(base32Decode("not base32!")).toBeUndefined();
  });

  it("takes a code one step early or late, but only once", () => {
    const secret = base32Encode(RFC_SECRET);
    const now = 1_111_111_109_000;
    const late = hotp(RFC_SECRET, totpStep(now) - 1);
    const step = checkTotp(secret, late, now);
    expect(step).toBe(totpStep(now) - 1);
    expect(checkTotp(secret, late, now, step)).toBeUndefined();
    expect(checkTotp(secret, hotp(RFC_SECRET, totpStep(now) - 2), now)).toBeUndefined();
    expect(checkTotp(secret, "12345", now)).toBeUndefined();
  });

  it("gives an otpauth link an app can read", () => {
    const uri = otpauthUri("ABC", "Ben");
    expect(uri).toMatch(/^otpauth:\/\/totp\/DomusVox%3ABen\?/u);
    expect(new URL(uri).searchParams.get("secret")).toBe("ABC");
  });
});
