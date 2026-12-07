/**
 * The FRITZ!Box reader of the `domusvox` server (#522), set up through
 * FRITZBOX_ADDRESS (default http://fritz.box:49000), FRITZBOX_USER and
 * FRITZBOX_PASSWORD (or FRITZBOX_PASSWORD_FILE). The password stays on the
 * server. A FRITZ!Box user with the right "FRITZ!Box settings" is needed.
 */
import type { NetworkReading } from "@domusvox/core";
import { readingFromMesh } from "./mesh.ts";
import { fetchMeshList, type FritzBoxAccess } from "./tr064.ts";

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

export interface FritzBoxReader {
  readonly id: "fritzbox";
  readonly name: string;
  readonly read: () => Promise<NetworkReading>;
}

/** The reader, or undefined when no password is set. */
export async function fritzboxReaderFromEnv(env: Env): Promise<FritzBoxReader | undefined> {
  const password = await secret(env, "FRITZBOX_PASSWORD");
  if (!password) return undefined;
  const access: FritzBoxAccess = {
    url: env.FRITZBOX_ADDRESS?.trim() ? env.FRITZBOX_ADDRESS.trim() : "http://fritz.box:49000",
    user: env.FRITZBOX_USER?.trim() ?? "",
    password,
  };
  return {
    id: "fritzbox",
    name: "FRITZ!Box",
    read: async () => readingFromMesh(await fetchMeshList(access)),
  };
}
