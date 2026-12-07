/**
 * The UniFi reader of the `domusvox` server (#525), set up through
 * UNIFI_ADDRESS (e.g. https://192.168.1.1), UNIFI_API_KEY (or
 * UNIFI_API_KEY_FILE) and optionally UNIFI_SITE. The key stays on the
 * server. A console with a certificate of its own is trusted through
 * NODE_EXTRA_CA_CERTS.
 */
import type { NetworkReading } from "@domusvox/core";
import { fetchUnifiDevices, type UnifiAccess } from "./client.ts";
import { readingFromUnifi } from "./unifi.ts";

type Env = Readonly<Record<string, string | undefined>>;

async function secret(env: Env, name: string): Promise<string | undefined> {
  const file = env[`${name}_FILE`];
  if (file) {
    const { readFile } = await import("node:fs/promises");
    // The file name comes from the server's own environment, not from a request.
    const kept = (await readFile(file, "utf8")).trim();
    return kept === "" ? undefined : kept;
  }
  const value = env[name]?.trim();
  return value === "" ? undefined : value;
}

export interface UnifiReader {
  readonly id: "unifi";
  readonly name: string;
  readonly read: () => Promise<NetworkReading>;
}

/** The reader, or undefined when address or key is missing. */
export async function unifiReaderFromEnv(env: Env): Promise<UnifiReader | undefined> {
  const url = env.UNIFI_ADDRESS?.trim();
  const apiKey = await secret(env, "UNIFI_API_KEY");
  if (!url || !apiKey) return undefined;
  const site = env.UNIFI_SITE?.trim();
  const access: UnifiAccess = { url, apiKey, ...(site ? { site } : {}) };
  return {
    id: "unifi",
    name: "UniFi",
    read: async () => readingFromUnifi(await fetchUnifiDevices(access)),
  };
}
