import { describe, expect, it } from "vitest";
import { decodeLaser, laserAvailable } from "./bosch.ts";

const view = (bytes: readonly number[]) => new DataView(new Uint8Array(bytes).buffer);

/** A Bosch MT message: distance `metres` in measuring mode `mode`. */
function message(mode: number, metres: number): DataView {
  const v = new DataView(new ArrayBuffer(11));
  [0xc0, 0x55, 0x10, mode << 2].forEach((b, i) => {
    v.setUint8(i, b);
  });
  v.setFloat32(7, metres, true);
  return v;
}

describe("Bosch laser meter (#270)", () => {
  it("reads a distance in metres, as the meter shows it", () => {
    expect(decodeLaser(message(1, 3.8742))).toBeCloseTo(3.8742, 4);
    expect(decodeLaser(message(2, 1.25))).toBe(1.25);
  });

  it("tells a failed measurement and leaves out areas, angles and answers", () => {
    expect(decodeLaser(message(63, 0))).toBe("error");
    expect(decodeLaser(message(4, 12))).toBeUndefined();
    expect(decodeLaser(view([0xc0, 0x55, 0x02]))).toBeUndefined();
  });

  it("reads older meters (GLM) in twentieths of a millimetre", () => {
    const v = new DataView(new ArrayBuffer(6));
    v.setUint8(1, 0x04);
    v.setUint32(2, 51_234, true);
    expect(decodeLaser(v)).toBeCloseTo(2.5617, 4);
  });

  it("knows when the browser has no Web Bluetooth", () => {
    expect(laserAvailable()).toBe(false);
  });
});
