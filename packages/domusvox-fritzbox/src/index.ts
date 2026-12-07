/**
 * DomusVox and FRITZ!Box (#522, step 7 of #467): read only.
 *
 * - mesh.ts: the FRITZ!Box mesh list turned into a network reading
 * - dect.ts: handsets and DECT repeaters added to it (#531)
 * - tr064.ts: fetching the mesh list over TR-064 (server side, holds the password)
 */
export * from "./dect.ts";
export * from "./mesh.ts";
