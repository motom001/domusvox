/**
 * DomusVox and Home Assistant (issue #12): the second integration package
 * after Homey (D43).
 *
 * - homeassistant.ts: how entities, areas and floors map to DomusVox devices,
 *   states and places
 * - server.ts: the bridge in the DomusVox server, which holds the token
 */
export * from "./homeassistant.ts";
