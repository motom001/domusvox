import { describe, expect, it } from "vitest";
import { embeddedPicture } from "./embedded-picture.ts";

const answer = (bytes: number[], type: string, status = 200) =>
  (() =>
    Promise.resolve(
      new Response(new Uint8Array(bytes), { status, headers: { "content-type": type } }),
    )) as typeof fetch;

describe("embeddedPicture", () => {
  it("turns a picture into a data address", async () => {
    const href = await embeddedPicture(
      "https://example.org/a.jpg",
      answer([255, 216, 255], "image/jpeg"),
    );
    expect(href).toBe("data:image/jpeg;base64,/9j/");
  });

  it("gives up on errors, other content and blocked requests", async () => {
    const url = "https://example.org/a";
    expect(await embeddedPicture(url, answer([1], "image/png", 500))).toBeUndefined();
    expect(await embeddedPicture(url, answer([1], "text/xml"))).toBeUndefined();
    expect(await embeddedPicture(url, () => Promise.reject(new TypeError("CORS")))).toBeUndefined();
  });
});
