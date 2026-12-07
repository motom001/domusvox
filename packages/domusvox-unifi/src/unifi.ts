/**
 * UniFi devices as a network reading for `applyNetworkReading` in the core
 * (#525).
 *
 * The Network integration API lists a site's devices; each device's details
 * name its uplink device, its ports and its radios. The device id is the
 * external id. The API tells which device a box hangs on, not the port there,
 * so links come without a port. Clients are not counted: the API's client
 * list does not say which box a client is on.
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
import { CHANNEL_WIDTHS, RADIO_BANDS, WIFI_BANDS } from "@domusvox/core";

export const UNIFI = "unifi";

/** A device's details, the fields that are read. */
export interface UnifiDevice {
  readonly id: string;
  readonly name?: string;
  readonly model?: string;
  /** In the list an array ("switching", "accessPoint"), in the details an object with those keys. */
  readonly features?: readonly string[] | Readonly<Record<string, unknown>>;
  readonly uplink?: { readonly deviceId?: string };
  readonly interfaces?: {
    readonly radios?: readonly UnifiRadio[];
  };
}

export interface UnifiRadio {
  readonly frequencyGHz?: number;
  readonly channel?: number;
  readonly channelWidthMHz?: number;
  readonly wlanStandard?: string;
}

/** Consoles and gateways route; their model names start like this. */
const GATEWAY_MODELS = /^(UDM|UDR|UDW|UXG|USG|UCG|UX7|UX|EFG)/iu;

function featuresOf(device: UnifiDevice): Set<string> {
  const f = device.features;
  if (!f) return new Set();
  return new Set(Array.isArray(f) ? (f as readonly string[]) : Object.keys(f));
}

function roleOf(device: UnifiDevice): NetworkRole {
  if (GATEWAY_MODELS.test(device.model ?? "")) return "router";
  const features = featuresOf(device);
  if (features.has("accessPoint")) return "access_point";
  if (features.has("switching")) return "switch";
  return "other";
}

/** The radios of a device, one per band. */
export function unifiRadios(radios: readonly UnifiRadio[] | undefined): Radio[] {
  const out = new Map<WifiBand, Radio>();
  for (const r of radios ?? []) {
    const band = WIFI_BANDS.find((b) => b === r.frequencyGHz);
    if (band === undefined || out.has(band)) continue;
    const width = CHANNEL_WIDTHS.find((w): w is ChannelWidth => w === r.channelWidthMHz);
    out.set(band, {
      band,
      ...(typeof r.channel === "number" && r.channel > 0 ? { channel: r.channel } : {}),
      ...(width ? { width } : {}),
    });
  }
  return [...out.values()].sort(
    (a, b) => RADIO_BANDS.indexOf(a.band) - RADIO_BANDS.indexOf(b.band),
  );
}

/** The site's devices (with details) as a reading. */
export function readingFromUnifi(devices: readonly UnifiDevice[]): NetworkReading {
  const known = new Set(devices.map((d) => d.id));
  const read: ReadDevice[] = devices.map((d) => {
    const radios = unifiRadios(d.interfaces?.radios);
    return {
      externalId: d.id,
      name: [d.name, d.model].map((n) => n?.trim()).find(Boolean) ?? "UniFi",
      role: roleOf(d),
      ...(radios.length > 0 ? { radios } : {}),
    };
  });
  const links: ReadLink[] = devices
    .filter((d) => d.uplink?.deviceId && known.has(d.uplink.deviceId))
    .map((d) => ({
      from: { externalId: d.uplink?.deviceId ?? "" },
      to: { externalId: d.id },
      medium: "cable",
    }));
  return { integration: UNIFI, devices: read, links };
}
