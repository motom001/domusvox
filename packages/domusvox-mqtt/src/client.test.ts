import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import {
  connectPacket,
  MqttClient,
  publishPacket,
  readPackets,
  remainingLength,
} from "./client.ts";

describe("MQTT 3.1.1 packets (#536)", () => {
  it("counts the remaining length in sevens", () => {
    expect([...remainingLength(0)]).toEqual([0]);
    expect([...remainingLength(127)]).toEqual([0x7f]);
    expect([...remainingLength(128)]).toEqual([0x80, 0x01]);
    expect([...remainingLength(16_383)]).toEqual([0xff, 0x7f]);
    expect([...remainingLength(2_097_152)]).toEqual([0x80, 0x80, 0x80, 0x01]);
  });

  it("connects with clean session, last will, user and password", () => {
    const bytes = connectPacket({
      url: "mqtt://broker",
      clientId: "dv",
      username: "u",
      password: "p",
      will: { topic: "domusvox/status", payload: "offline", retain: true },
      keepAlive: 60,
    });
    expect(bytes[0]).toBe(0x10);
    // Protocol name, level 4, flags: user, password, will retain, will, clean session.
    expect(bytes.subarray(2, 10)).toEqual(Buffer.from([0, 4, 77, 81, 84, 84, 4, 0xe6]));
    expect(bytes.subarray(10, 12).readUInt16BE()).toBe(60);
    expect(bytes.includes(Buffer.from("domusvox/status"))).toBe(true);
    expect(bytes[1]).toBe(bytes.length - 2);
  });

  it("publishes retained with QoS 0", () => {
    const bytes = publishPacket("a/b", "ON", true);
    expect([...bytes]).toEqual([0x31, 7, 0, 3, 97, 47, 98, 79, 78]);
    expect(publishPacket("a", "", false)[0]).toBe(0x30);
  });

  it("reads whole packets and keeps the rest for later", () => {
    const connack = Buffer.from([0x20, 2, 0, 0]);
    const pingresp = Buffer.from([0xd0, 0]);
    const { packets, rest } = readPackets(Buffer.concat([connack, pingresp, Buffer.from([0x20])]));
    expect(packets.map((p) => p.type)).toEqual([2, 13]);
    expect([...packets[0]!.body]).toEqual([0, 0]);
    expect([...rest]).toEqual([0x20]);
  });
});

describe("the MQTT client (#536)", () => {
  async function broker(code: number) {
    const got: { type: number; body: Buffer }[] = [];
    let connects = 0;
    const server = createServer((socket) => {
      let buffer: Buffer = Buffer.alloc(0);
      socket.on("data", (chunk: Buffer) => {
        const { packets, rest } = readPackets(Buffer.concat([buffer, chunk]));
        buffer = rest;
        for (const p of packets) {
          got.push(p);
          if (p.type === 1) {
            connects++;
            socket.write(Buffer.from([0x20, 2, 0, code]));
          }
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `mqtt://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
    return { server, url, got, connects: () => connects };
  }

  it("connects and publishes to a broker", async () => {
    const { server, url, got } = await broker(0);
    const client = new MqttClient({ url, clientId: "test" });
    const connected = new Promise<void>((resolve) =>
      client.onState((s) => {
        if (s.connected) resolve();
      }),
    );
    client.start();
    await connected;
    expect(client.publish("domusvox/demo/house/status", "ok")).toBe(true);
    await new Promise((r) => setTimeout(r, 50));
    client.stop();
    await new Promise((r) => setTimeout(r, 50));
    server.close();
    const publish = got.find((p) => p.type === 3);
    expect(publish?.body.subarray(2, 28).toString()).toBe("domusvox/demo/house/status");
    expect(publish?.body.subarray(28).toString()).toBe("ok");
    expect(got.at(-1)?.type).toBe(14); // DISCONNECT
  });

  it("does not try a wrong password again", async () => {
    const { server, url, connects } = await broker(4);
    const client = new MqttClient({ url, clientId: "test", username: "u", password: "wrong" });
    const refused = new Promise<string | undefined>((resolve) =>
      client.onState((s) => {
        if (!s.connected) resolve(s.problem);
      }),
    );
    client.start();
    expect(await refused).toBe("user or password");
    await new Promise((r) => setTimeout(r, 1300));
    expect(connects()).toBe(1);
    expect(client.publish("a", "b")).toBe(false);
    client.stop();
    server.close();
  });
});
