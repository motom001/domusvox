/**
 * The FRITZ!Box mesh list (TR-064 Hosts:1 `X_AVM-DE_GetMeshListPath`, then a
 * JSON file) as a network reading for `applyNetworkReading` in the core.
 *
 * Mesh nodes (`is_meshed`) are the boxes: the mesh master is the router, a
 * node reached by cable is an access point, one reached over Wi-Fi or
 * powerline a repeater. Every other node is a client: it is only counted at
 * the box it hangs on, and its name and addresses are dropped here, before
 * anything is kept.
 */
import type {
  LinkMedium,
  NetworkReading,
  NetworkRole,
  Radio,
  ReadDevice,
  ReadLink,
  WifiBand,
} from "@domusvox/core";
import { RADIO_BANDS } from "@domusvox/core";

export const FRITZBOX = "fritzbox";

/** The parts of the mesh list that are read; everything else is ignored. */
export interface MeshList {
  readonly schema_version?: string;
  readonly nodes?: readonly MeshNode[];
}

export interface MeshNode {
  readonly uid: string;
  readonly device_name?: string;
  readonly device_model?: string;
  readonly is_meshed?: boolean;
  /** "master", "slave" or "unknown". */
  readonly mesh_role?: string;
  readonly node_interfaces?: readonly MeshInterface[];
}

export interface MeshInterface {
  readonly uid: string;
  /** E.g. "LAN:1", "AP:2G:0", "AP:5G:0", "UPLINK:5G:0", "PLC". */
  readonly name?: string;
  /** "LAN", "WLAN" or "PLC". */
  readonly type?: string;
  readonly current_channel?: number;
  readonly node_links?: readonly MeshLink[];
}

export interface MeshLink {
  readonly uid?: string;
  /** "CONNECTED" or "DISCONNECTED". */
  readonly state?: string;
  readonly node_1_uid: string;
  readonly node_2_uid: string;
  readonly node_interface_1_uid?: string;
  readonly node_interface_2_uid?: string;
  /** kbit/s. */
  readonly max_data_rate_rx?: number;
  readonly max_data_rate_tx?: number;
}

const BANDS: Record<string, WifiBand> = { "2G": 2.4, "5G": 5, "6G": 6 };

const MEDIUM: Record<string, LinkMedium> = { LAN: "cable", WLAN: "mesh", PLC: "powerline" };

/** "LAN:1" → "LAN 1"; Wi-Fi interfaces have no port worth naming. */
function portOf(iface: MeshInterface | undefined): string | undefined {
  if (!iface?.name || iface.type !== "LAN") return undefined;
  return iface.name.replace(/:/gu, " ");
}

/** The radios a box sends with: its "AP:…" Wi-Fi interfaces, one per band. */
function radiosOf(node: MeshNode): Radio[] {
  const radios = new Map<WifiBand, Radio>();
  for (const iface of node.node_interfaces ?? []) {
    if (iface.type !== "WLAN") continue;
    const [kind, band] = (iface.name ?? "").split(":");
    const ghz = band ? BANDS[band] : undefined;
    if (kind !== "AP" || ghz === undefined || radios.has(ghz)) continue;
    const channel = iface.current_channel;
    radios.set(ghz, {
      band: ghz,
      ...(typeof channel === "number" && channel > 0 ? { channel } : {}),
    });
  }
  return [...radios.values()].sort(
    (a, b) => RADIO_BANDS.indexOf(a.band) - RADIO_BANDS.indexOf(b.band),
  );
}

/** Turns the mesh list into what the core merges; clients only as counts. */
export function readingFromMesh(mesh: MeshList): NetworkReading {
  const nodes = mesh.nodes ?? [];
  const boxes = new Map(nodes.filter((n) => n.is_meshed === true).map((n) => [n.uid, n]));
  const interfaces = new Map(
    nodes.flatMap((n) => (n.node_interfaces ?? []).map((i) => [i.uid, i])),
  );

  // Each link shows up at both ends: keep it once.
  const links = new Map<string, { link: MeshLink; medium: LinkMedium }>();
  for (const node of nodes) {
    for (const iface of node.node_interfaces ?? []) {
      for (const link of iface.node_links ?? []) {
        if (link.state !== undefined && link.state !== "CONNECTED") continue;
        const key = link.uid ?? [link.node_1_uid, link.node_2_uid].sort().join("~");
        if (!links.has(key)) links.set(key, { link, medium: MEDIUM[iface.type ?? ""] ?? "cable" });
      }
    }
  }

  const readLinks: ReadLink[] = [];
  const clients = new Map<string, Set<string>>();
  const uplink = new Map<string, LinkMedium>();
  const master = [...boxes.values()].find((b) => b.mesh_role === "master");
  for (const { link, medium } of links.values()) {
    const a = boxes.get(link.node_1_uid);
    const b = boxes.get(link.node_2_uid);
    if (a && b) {
      const speed = Math.round(
        Math.max(link.max_data_rate_rx ?? 0, link.max_data_rate_tx ?? 0) / 1000,
      );
      const fromPort = portOf(interfaces.get(link.node_interface_1_uid ?? ""));
      const toPort = portOf(interfaces.get(link.node_interface_2_uid ?? ""));
      readLinks.push({
        from: { externalId: a.uid, ...(fromPort ? { port: fromPort } : {}) },
        to: { externalId: b.uid, ...(toPort ? { port: toPort } : {}) },
        medium,
        ...(speed > 0 ? { speed } : {}),
      });
      // How a box that is not the master is reached: by cable it is an access point.
      for (const box of [a, b])
        if (box !== master && !uplink.has(box.uid)) uplink.set(box.uid, medium);
      continue;
    }
    const box = a ?? b;
    const client = a ? link.node_2_uid : link.node_1_uid;
    if (!box) continue;
    const set = clients.get(box.uid) ?? new Set<string>();
    set.add(client);
    clients.set(box.uid, set);
  }

  const roleOf = (node: MeshNode): NetworkRole => {
    if (node.mesh_role === "master") return "router";
    return uplink.get(node.uid) === "cable" ? "access_point" : "repeater";
  };

  const devices: ReadDevice[] = [...boxes.values()].map((node) => {
    const radios = radiosOf(node);
    return {
      externalId: node.uid,
      name: [node.device_name, node.device_model].map((n) => n?.trim()).find(Boolean) ?? "FRITZ!",
      role: roleOf(node),
      ...(radios.length > 0 ? { radios } : {}),
    };
  });

  return {
    integration: FRITZBOX,
    devices,
    links: readLinks,
    clients: Object.fromEntries([...clients].map(([uid, set]) => [uid, set.size])),
  };
}
