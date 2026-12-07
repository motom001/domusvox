/**
 * The Omada reader of the `domusvox` server (#525), set up through
 * OMADA_ADDRESS (e.g. https://omada.local:8043), OMADA_ID (the omadacId),
 * OMADA_CLIENT_ID, OMADA_CLIENT_SECRET (or OMADA_CLIENT_SECRET_FILE) and
 * optionally OMADA_SITE. The secret stays on the server. A controller with a
 * certificate of its own is trusted through NODE_EXTRA_CA_CERTS.
 */
import type { NetworkReading } from "@domusvox/core";
import { fetchOmadaSite, type OmadaAccess } from "./client.ts";
import { readingFromOmada } from "./omada.ts";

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

export interface OmadaReader {
  readonly id: "omada";
  readonly name: string;
  readonly read: () => Promise<NetworkReading>;
}

/** The reader, or undefined when address, id, client id or secret is missing. */
export async function omadaReaderFromEnv(env: Env): Promise<OmadaReader | undefined> {
  const url = env.OMADA_ADDRESS?.trim();
  const omadacId = env.OMADA_ID?.trim();
  const clientId = env.OMADA_CLIENT_ID?.trim();
  const clientSecret = await secret(env, "OMADA_CLIENT_SECRET");
  if (!url || !omadacId || !clientId || !clientSecret) return undefined;
  const site = env.OMADA_SITE?.trim();
  const access: OmadaAccess = { url, omadacId, clientId, clientSecret, ...(site ? { site } : {}) };
  return {
    id: "omada",
    name: "Omada",
    read: async () => {
      const found = await fetchOmadaSite(access);
      return readingFromOmada(found.devices, found.radios);
    },
  };
}
