import { describe, expect, it } from "vitest";
import { cleanAddress, KioskLink } from "./kiosk.ts";

/** A Fully Kiosk in memory: answers deviceInfo and notes every command. */
function fakeFully(password = "secret") {
  const calls: URL[] = [];
  const fetch = ((input: URL | RequestInfo) => {
    const url = new URL(input instanceof Request ? input.url : input);
    calls.push(url);
    const given = url.searchParams.get("password");
    // A test double, not a real password check.
    // eslint-disable-next-line security/detect-possible-timing-attacks
    if (given !== password) {
      return Response.json({
        status: "Error",
        statustext: "Please enter your Remote Admin password",
      });
    }
    if (url.searchParams.get("cmd") === "deviceInfo") {
      return Promise.resolve(
        Response.json({
          screenOn: true,
          screenBrightness: 120,
          batteryLevel: 81,
          isPlugged: true,
          appVersionName: "1.57",
          deviceModel: "SM-X230",
          ip4: "192.168.1.20",
        }),
      );
    }
    return Promise.resolve(Response.json({ status: "OK", statustext: "done" }));
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

describe("Fully Kiosk (#417)", () => {
  it("accepts only a plain address with port", () => {
    expect(cleanAddress("192.168.1.20")).toBe("http://192.168.1.20:2323");
    expect(cleanAddress("https://tablet.local:2324")).toBe("https://tablet.local:2324");
    expect(cleanAddress("file:///etc/passwd")).toBeUndefined();
    expect(cleanAddress("http://a:b@tablet.local:2323")).toBeUndefined(); // pii-check: ignore
    expect(cleanAddress("http://tablet.local:2323/x")).toBeUndefined();
  });

  it("asks the tablet and keeps only what the Workbench shows", async () => {
    const fully = fakeFully();
    const kiosk = new KioskLink({ fetch: fully.fetch });
    const view = await kiosk.save("hall", "http://192.168.1.20:2323", "secret");
    expect(view).toEqual({
      set: true,
      address: "http://192.168.1.20:2323",
      info: {
        screenOn: true,
        brightness: 120,
        battery: 81,
        plugged: true,
        version: "1.57",
        model: "SM-X230",
      },
    });
    expect(JSON.stringify(view)).not.toContain("secret");
  });

  it("says when the password is wrong", async () => {
    const kiosk = new KioskLink({ fetch: fakeFully().fetch });
    expect(await kiosk.save("hall", "http://192.168.1.20:2323", "wrong")).toMatchObject({
      problem: "unauthorized",
    });
  });

  it("keeps the password when it is left empty", async () => {
    const fully = fakeFully();
    const kiosk = new KioskLink({ fetch: fully.fetch });
    await kiosk.save("hall", "http://192.168.1.20:2323", "secret");
    expect(await kiosk.save("hall", "http://192.168.1.21:2323", "")).toMatchObject({
      address: "http://192.168.1.21:2323",
      info: { model: "SM-X230" },
    });
  });

  it("sends commands and sets the brightness within 0 to 255", async () => {
    const fully = fakeFully();
    const kiosk = new KioskLink({ fetch: fully.fetch });
    await kiosk.save("hall", "http://192.168.1.20:2323", "secret");
    await kiosk.command("hall", "restartApp");
    await kiosk.command("hall", "brightness", 400);
    const [restart, brightness] = fully.calls.slice(-2);
    expect(restart?.searchParams.get("cmd")).toBe("restartApp");
    expect(brightness?.searchParams.get("cmd")).toBe("setStringSetting");
    expect(brightness?.searchParams.get("key")).toBe("screenBrightness");
    expect(brightness?.searchParams.get("value")).toBe("255");
  });

  it("says when the tablet cannot be reached", async () => {
    const kiosk = new KioskLink({
      fetch: () => Promise.reject(new Error("down")),
    });
    expect(await kiosk.save("hall", "http://192.168.1.20:2323", "secret")).toMatchObject({
      problem: "unreachable",
    });
  });
});
