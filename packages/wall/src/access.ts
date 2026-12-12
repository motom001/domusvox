/**
 * What this browser may do (#413, #414, D61), asked once per page. Until the
 * server answers, everything shows as before; a page then hides what the
 * tablet may not do. The server checks every request on its own.
 */
import { roleAllows, whoAmI, type Me, type Role } from "@domusvox/hub";
import { createContext } from "preact";
import { useContext, useEffect, useState } from "preact/hooks";

let asked: Promise<Me> | undefined;

/** The answer for this page; asked only once. */
export function me(): Promise<Me> {
  asked ??= whoAmI({ base: "." });
  return asked;
}

/** Asks again, e.g. after this browser was paired. */
export function askAgain(): Promise<Me> {
  asked = undefined;
  return me();
}

/** What this browser may do, or undefined while the server has not answered. */
export function useMe(): Me | undefined {
  const [value, setValue] = useState<Me | undefined>();
  useEffect(() => {
    let gone = false;
    void me().then((answer) => {
      if (!gone) setValue(answer);
    });
    return () => {
      gone = true;
    };
  }, []);
  return value;
}

/** True unless the server said this browser may not do it. */
export function mayDo(answer: Me | undefined, needed: Role): boolean {
  return answer === undefined || roleAllows(answer.role, needed);
}

/**
 * True on a tablet that sets up its own flat (#506): it may place furniture,
 * devices and notes in the flat's rooms, from the Workbench views for that.
 * Walls, doors, zones and tablets stay with a tablet for the whole house.
 */
export function setsUpFlat(answer: Me | undefined): boolean {
  if (!answer || answer.unlockedUntil || roleAllows(answer.role, "setup")) return false;
  // A signed-in person brings their own zones (#683), not the tablet's.
  const scope = answer.person ? answer.person.scope : answer.tablet?.scope;
  return scope?.zones.some((z) => z.role === "setup") ?? false;
}

/** False on a tablet that may only view: switches show their state only (#414). */
export const MaySwitchContext = createContext(true);

export function useMaySwitch(): boolean {
  return useContext(MaySwitchContext);
}

/** False on a tablet that may not set up: a locked door shows its state only (#236). */
export const MayUnlockContext = createContext(true);

export function useMayUnlock(): boolean {
  return useContext(MayUnlockContext);
}
