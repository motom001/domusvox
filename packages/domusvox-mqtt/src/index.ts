/**
 * DomusVox results over MQTT, with Home Assistant discovery (#536, epic #540).
 *
 * - discovery.ts: values as topics and Home Assistant discovery configs
 * - client.ts: just enough MQTT 3.1.1 to publish retained messages
 * - server.ts: the publisher in the DomusVox server, set up through the environment
 */
export * from "./discovery.ts";
