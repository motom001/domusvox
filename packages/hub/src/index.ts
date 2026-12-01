/**
 * The DomusVox core in the home network (D53).
 *
 * - messages.ts: what the core and the views say to each other
 * - server.ts: the device hub in the DomusVox server, fed by the integrations
 * - browser.ts: the views' connection to it
 */
export type * from "./messages.ts";
export * from "./browser.ts";
