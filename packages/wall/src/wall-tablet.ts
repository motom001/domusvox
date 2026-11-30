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
