/**
 * DomusVox and TP-Link Omada (#525, step 8 of #467): read only.
 *
 * - omada.ts: the controller's devices and radios as a network reading
 * - client.ts: fetching them over the Open API (server side, holds the secret)
 */
export * from "./omada.ts";
