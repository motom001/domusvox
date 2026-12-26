/**
 * On the wall tablet the Hallway View runs as an installed app in full
 * screen. There the screen should stay on, like a clock on the wall.
 * In a normal browser tab nothing changes.
 */
// Older tablets lack the Wake Lock API, although the DOM types say it exists.
/* eslint-disable @typescript-eslint/no-unnecessary-condition */
export function isInstalledApp(): boolean {
  return (
    window.matchMedia?.("(display-mode: fullscreen), (display-mode: standalone)").matches ?? false
  );
}

const WALL_KEY = "domusvox.wall";

/**
 * Wall mode (#190): the home fills the screen, small print moves into a menu.
 * On when DomusVox runs as installed app in full screen, or when the address
 * says "?wall" once (for kiosk browsers, which do not count as installed);
 * "?wall=0" turns that off again. "?wall=preview" shows it for this page only,
 * so a look from the computer does not turn the computer into the tablet (#855).
 */
export function isWallMode(): boolean {
  const param = new URLSearchParams(window.location.search).get("wall");
  if (param === "preview") return true;
  try {
    if (param === "0") localStorage.removeItem(WALL_KEY);
    else if (param !== null) localStorage.setItem(WALL_KEY, "1");
    if (param === null && localStorage.getItem(WALL_KEY) === "1") return true;
  } catch {
    // Not kept; the address decides for this visit.
  }
  if (param !== null) return param !== "0";
  return isInstalledApp();
}

/** Keeps the screen on while the app is visible. Returns a function that stops it. */
export function keepScreenOn(): () => void {
  if (!("wakeLock" in navigator) || !navigator.wakeLock) return () => undefined;
  let lock: WakeLockSentinel | undefined;
  const request = () => {
    if (document.visibilityState !== "visible") return;
    navigator.wakeLock
      .request("screen")
      .then((sentinel) => {
        lock = sentinel;
      })
      .catch(() => {
        // Battery saver or no permission: the screen then follows the tablet's settings.
      });
  };
  // The browser drops the lock when the tablet hides the app; ask again on return.
  document.addEventListener("visibilitychange", request);
  request();
  return () => {
    document.removeEventListener("visibilitychange", request);
    void lock?.release();
  };
}
/* eslint-enable @typescript-eslint/no-unnecessary-condition */
