import { describe, expect, it } from "vitest";
import { fromEditor, toEditor } from "./editor-names.ts";

const envelope = { type: "openplan3d", version: 1 } as const;

describe("the fork's names on the wire", () => {
  it("sends the fork's kinds with its prefix and leaves Embed v1's alone", () => {
    for (const kind of ["states", "marks", "overlay", "view", "links", "show"]) {
      expect(toEditor({ ...envelope, kind, id: "a" })).toEqual({
        ...envelope,
        kind: `x-domusvox-${kind}`,
        id: "a",
      });
    }
    const ready = { ...envelope, kind: "ready" };
    expect(toEditor(ready)).toBe(ready);
    expect(toEditor("load")).toBe("load");
  });

  it("prefixes the fork's load fields and keeps v1's", () => {
    const load = {
      ...envelope,
      kind: "load",
      id: "house",
      plan: { story: 0 },
      settings: { language: "de" },
      done: false,
      look: { accent: "#123456" },
      start: "templates",
      catalogTitle: "Pakete",
      north: 12,
    };
    expect(toEditor(load)).toEqual({
      ...envelope,
      kind: "load",
      id: "house",
      plan: { story: 0 },
      settings: { language: "de" },
      done: false,
      "x-domusvox-look": { accent: "#123456" },
      "x-domusvox-start": "templates",
      "x-domusvox-catalogTitle": "Pakete",
      "x-domusvox-north": 12,
    });
  });

  it("reads the editor's prefixed kinds and fields as the plain ones, and plain ones still", () => {
    expect(fromEditor({ ...envelope, kind: "x-domusvox-tapped", element: "room" })).toEqual({
      ...envelope,
      kind: "tapped",
      element: "room",
    });
    expect(
      fromEditor({
        ...envelope,
        kind: "changed",
        revision: 2,
        project: { id: "p" },
        "x-domusvox-rooms": [{ id: "r" }],
        "x-domusvox-furniture": [],
      }),
    ).toEqual({
      ...envelope,
      kind: "changed",
      revision: 2,
      project: { id: "p" },
      rooms: [{ id: "r" }],
      furniture: [],
    });
    expect(fromEditor({ ...envelope, kind: "loaded", "x-domusvox-project": { id: "p" } })).toEqual({
      ...envelope,
      kind: "loaded",
      project: { id: "p" },
    });
    expect(fromEditor({ ...envelope, kind: "open", id: "a" })).toEqual({
      ...envelope,
      kind: "open",
      id: "a",
    });
    expect(fromEditor(null)).toBeNull();
    expect(fromEditor({ type: "other", kind: "x-domusvox-open" })).toEqual({
      type: "other",
      kind: "x-domusvox-open",
    });
  });
});
