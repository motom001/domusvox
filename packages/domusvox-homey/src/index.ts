/**
 * DomusVox and Homey Pro (issue #47): the reference integration package.
 *
 * - homey.ts: how Homey devices and zones map to DomusVox devices and states
 * - server.ts: the bridge in the DomusVox server, which holds the API key
 * - places.ts: floors and rooms taken over from Homey zones (#366)
 */
export * from "./homey.ts";
export * from "./places.ts";
export * from "./places.ts";
