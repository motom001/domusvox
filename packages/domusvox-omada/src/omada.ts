/**
 * TP-Link Omada devices as a network reading for `applyNetworkReading` in the
 * core (#525).
 *
 * The controller lists gateway, switches and access points of a site, each
 * with its MAC address (the external id; it belongs to the box, not to a
 * person), the device it hangs on and the port there, and the number of
 * connected clients. An access point's radios come from its own request.
 * Clients are only counted.
 */
import type {
  ChannelWidth,
  NetworkReading,
  NetworkRole,
  Radio,
  ReadDevice,
  ReadLink,
  WifiBand,
} from "@domusvox/core";
import { CHANNEL_WIDTHS } from "@domusvox/core";

export const OMADA = "omada";

/** One device of a site, the fields that are read. */
export interface OmadaDevice {
  readonly mac: string;
  readonly name?: string;
  readonly model?: string;
  /** "gateway", "switch", "ap" (and "olt" and others, read as other). */
  readonly type?: string;
  readonly uplinkDeviceMac?: string;
  readonly uplinkDevicePort?: number | string;
  /** True when an access point reaches its uplink over Wi-Fi (mesh). */
  readonly wirelessUplinked?: boolean;
  readonly clientNum?: number;
}

/** One radio of an access point: the actual channel, e.g. "36 / 5180MHz", width "80MHz", power in dBm. */
export interface OmadaRadio {
  readonly actualChannel?: string;
  readonly bandWidth?: string;
  readonly txPower?: number;
}

/** An access point's radios as `…/aps/{mac}/radios` answers them. */
export interface OmadaRadios {
  readonly wp2g?: OmadaRadio;
  readonly wp5g?: OmadaRadio;
  readonly wp5g2?: OmadaRadio;
  readonly wp6g?: OmadaRadio;
}

const ROLES: Record<string, NetworkRole> = {
  gateway: "router",
  switch: "switch",
  ap: "access_point",
};

const BANDS: readonly [keyof OmadaRadios, WifiBand][] = [
  ["wp2g", 2.4],
  ["wp5g", 5],
  ["wp5g2", 5],
  ["wp6g", 6],
];

/** "36 / 5180MHz" → 36; "Auto" → undefined. */
function channelOf(actual: string | undefined): number | undefined {
  const n = Number.parseInt(actual ?? "", 10);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

/** "80MHz" or "20/40MHz" → the widest width named. */
function widthOf(text: string | undefined): ChannelWidth | undefined {
  const numbers = [...(text ?? "").matchAll(/\d+/gu)].map((m) => Number(m[0]));
  return CHANNEL_WIDTHS.filter((w) => numbers.includes(w)).at(-1);
}

/** The radios of one access point, one per band (the first 5 GHz radio wins). */
export function omadaRadios(radios: OmadaRadios | undefined): Radio[] {
  const out = new Map<WifiBand, Radio>();
  for (const [key, band] of BANDS) {
    const r = radios?.[key];
    if (!r || out.has(band)) continue;
    const channel = channelOf(r.actualChannel);
    const width = widthOf(r.bandWidth);
    out.set(band, {
      band,
      ...(channel ? { channel } : {}),
      ...(width ? { width } : {}),
      ...(typeof r.txPower === "number" && r.txPower > 0 ? { txPower: r.txPower } : {}),
    });
  }
  return [...out.values()];
}

const macKey = (mac: string): string => mac.toUpperCase().replace(/[^0-9A-F]/gu, "");

/** The site's devices, with each access point's radios by MAC, as a reading. */
export function readingFromOmada(
  devices: readonly OmadaDevice[],
  radios: Readonly<Record<string, OmadaRadios>> = {},
): NetworkReading {
  const radiosByMac = new Map(Object.entries(radios).map(([mac, r]) => [macKey(mac), r]));
  const known = new Set(devices.map((d) => macKey(d.mac)));
  const read: ReadDevice[] = devices.map((d) => {
    const role = ROLES[d.type ?? ""] ?? "other";
    const own = role === "access_point" ? omadaRadios(radiosByMac.get(macKey(d.mac))) : [];
    return {
      externalId: macKey(d.mac),
      name: [d.name, d.model].map((n) => n?.trim()).find(Boolean) ?? "Omada",
      role,
      ...(own.length > 0 ? { radios: own } : {}),
    };
  });
  const links: ReadLink[] = devices
    .filter((d) => d.uplinkDeviceMac && known.has(macKey(d.uplinkDeviceMac)))
    .map((d) => {
      const port = d.uplinkDevicePort;
      return {
        from: {
          externalId: macKey(d.uplinkDeviceMac ?? ""),
          ...(port !== undefined && port !== "" ? { port: String(port) } : {}),
        },
        to: { externalId: macKey(d.mac) },
        medium: d.wirelessUplinked === true ? "mesh" : "cable",
      };
    });
  const clients = Object.fromEntries(
    devices
      .filter((d) => typeof d.clientNum === "number" && d.clientNum > 0)
      .map((d) => [macKey(d.mac), d.clientNum ?? 0]),
  );
  return { integration: OMADA, devices: read, links, clients };
}
