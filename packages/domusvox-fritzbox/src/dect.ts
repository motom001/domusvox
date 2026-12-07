/**
 * The DECT devices of a FRITZ!Box (#531) added to a network reading: every
 * registered handset hangs on the base with a link of the medium "dect", a
 * DECT repeater (model with "Repeater") is a repeater sending DECT. The base
 * is the mesh master when the mesh was read too, else the FRITZ!Box as a
 * DECT base on its own (when another system, e.g. Omada, runs the network).
 *
 * Only what the house keeps is passed on: name and kind. Whether a handset
 * is switched on right now is state and stays out.
 */
import type { NetworkReading, ReadDevice, ReadLink } from "@domusvox/core";
import { FRITZBOX } from "./mesh.ts";
import type { DectEntry } from "./tr064.ts";

/** The external id of the FRITZ!Box as a DECT base when the mesh was not read. */
export const DECT_BASE_ID = "dect-base";

const isRepeater = (e: DectEntry) => /repeater/iu.test(e.model) || /repeater/iu.test(e.name);

/** Adds the DECT devices to a reading (or makes one with the FRITZ!Box as base). */
export function withDect(
  reading: NetworkReading | undefined,
  entries: readonly DectEntry[],
): NetworkReading {
  const devices: ReadDevice[] = [...(reading?.devices ?? [])];
  const links: ReadLink[] = [...(reading?.links ?? [])];
  let baseAt = devices.findIndex((d) => d.role === "router");
  if (baseAt < 0) {
    devices.push({ externalId: DECT_BASE_ID, name: "FRITZ!Box", role: "dect_base" });
    baseAt = devices.length - 1;
  }
  const base = devices[baseAt];
  if (base && !(base.radios ?? []).some((r) => r.band === "dect")) {
    devices[baseAt] = { ...base, radios: [...(base.radios ?? []), { band: "dect" }] };
  }
  const baseId = base?.externalId ?? DECT_BASE_ID;
  for (const e of entries) {
    const externalId = `dect-${e.id}`;
    const repeater = isRepeater(e);
    devices.push({
      externalId,
      name: e.name.trim() || e.model.trim() || (repeater ? "DECT repeater" : "Handset"),
      role: repeater ? "repeater" : "phone",
      ...(repeater ? { radios: [{ band: "dect" as const }] } : {}),
    });
    links.push({ from: { externalId: baseId }, to: { externalId }, medium: "dect" });
  }
  return {
    ...(reading ?? {}),
    integration: reading?.integration ?? FRITZBOX,
    devices,
    links,
  };
}
