/**
 * DomusVox and UniFi (#525, step 8 of #467): read only.
 *
 * - unifi.ts: the console's devices and radios as a network reading
 * - client.ts: fetching them over the Network integration API (server side, holds the key)
 */
export * from "./unifi.ts";
