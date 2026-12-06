import { describe, expect, it } from "vitest";
import { codeFromHash } from "./Pair.tsx";
import { pairLink, showCode } from "./Tablets.tsx";

describe("pairing codes on the page", () => {
  it("groups a code for reading aloud", () => {
    expect(showCode("ABCDEFGH")).toBe("ABCD-EFGH");
    expect(showCode("ABC")).toBe("ABC");
  });

  it("puts the code after # so it never reaches a server log", () => {
    const link = pairLink("ABCDEFGH", new URL("http://nas.local:8080/tablets.html"));
    expect(link).toBe("http://nas.local:8080/pair.html#code=ABCDEFGH");
    expect(codeFromHash(new URL(link).hash)).toBe("ABCDEFGH");
    expect(codeFromHash("")).toBe("");
  });

  it("keeps a sub path, e.g. behind Home Assistant", () => {
    expect(pairLink("ABCDEFGH", new URL("http://ha.local/api/hassio_ingress/x/tablets.html"))).toBe(
      "http://ha.local/api/hassio_ingress/x/pair.html#code=ABCDEFGH",
    );
  });
});
