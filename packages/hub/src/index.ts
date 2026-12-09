/**
 * The DomusVox core in the home network (D53).
 *
 * - messages.ts: what the core and the views say to each other
 * - server.ts: the device hub in the DomusVox server, fed by the integrations
 * - browser.ts: the views' connection to it
 * - tablets-browser.ts: what this browser may do, pairing and the tablets (#413)
 * - ai-browser.ts: keys for AI assistants and their log (#497)
 * - persons-browser.ts: signing in, the own account and the persons (#683)
 */
export type * from "./messages.ts";
export * from "./browser.ts";
export * from "./tablets-browser.ts";
export * from "./ai-browser.ts";
export * from "./persons-browser.ts";
export * from "./docs-names.ts";
