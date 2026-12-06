import { describe, expect, it } from "vitest";
import { detectLocateDevice } from "./LocateHelp.tsx";

const UA = {
  iphoneSafari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
  iphoneChrome:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/138.0.7204.156 Mobile/15E148 Safari/604.1",
  iphoneInApp:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
  ipadDesktop:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15",
  samsungTab:
    "Mozilla/5.0 (Linux; Android 15; SM-X230) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Safari/537.36",
  androidChrome:
    "Mozilla/5.0 (Linux; Android 15; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36",
  windowsEdge:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36 Edg/138.0.0.0",
};

describe("detectLocateDevice (#399)", () => {
  it("tells Safari from Chrome on the iPhone", () => {
    expect(detectLocateDevice(UA.iphoneSafari, 5)).toEqual({
      platform: "ios-safari",
      browser: "Safari",
    });
    expect(detectLocateDevice(UA.iphoneChrome, 5)).toEqual({
      platform: "ios-app",
      browser: "Chrome",
    });
  });

  it("names no browser for a page shown inside another app", () => {
    expect(detectLocateDevice(UA.iphoneInApp, 5)).toEqual({ platform: "ios-app" });
  });

  it("sees an iPad that asks for the desktop site", () => {
    expect(detectLocateDevice(UA.ipadDesktop, 5).platform).toBe("ios-safari");
    expect(detectLocateDevice(UA.ipadDesktop, 0).platform).toBe("computer");
  });

  it("knows Android browsers", () => {
    expect(detectLocateDevice(UA.samsungTab)).toEqual({
      platform: "android",
      browser: "Samsung Internet",
    });
    expect(detectLocateDevice(UA.androidChrome)).toEqual({
      platform: "android",
      browser: "Chrome",
    });
  });

  it("treats everything else as a computer", () => {
    expect(detectLocateDevice(UA.windowsEdge)).toEqual({ platform: "computer" });
  });
});
