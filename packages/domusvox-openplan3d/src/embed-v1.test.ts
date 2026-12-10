import { describe, expect, it } from "vitest";
import { asJson, onlyEmbeddedPictures } from "./embed-v1.ts";

describe("pictures for openPlan3D's embed mode v1", () => {
  const picture = "data:image/png;base64,iVBORw0KGgo=";

  it("leaves a project whose pictures are inside it as it is", () => {
    const project = {
      floors: [{ id: "a", backgroundImage: { dataUrl: picture, opacity: 0.7 } }],
      customEntourage: [{ id: "s", dataUrl: picture }],
    };
    expect(onlyEmbeddedPictures(project)).toBe(project);
  });

  it("drops a background picture and a symbol given by address, and keeps the rest", () => {
    const project = {
      name: "Musterhaus",
      floors: [
        { id: "plot", backgroundImage: { dataUrl: "https://tiles.example/aerial.png" }, walls: [] },
        { id: "ground", backgroundImage: { dataUrl: picture } },
      ],
      customEntourage: [
        { id: "far", dataUrl: "https://example.org/tree.svg" },
        { id: "near", dataUrl: picture },
      ],
    };
    expect(onlyEmbeddedPictures(project)).toEqual({
      name: "Musterhaus",
      floors: [
        { id: "plot", walls: [] },
        { id: "ground", backgroundImage: { dataUrl: picture } },
      ],
      customEntourage: [{ id: "near", dataUrl: picture }],
    });
  });

  it("passes anything that is no project through", () => {
    expect(onlyEmbeddedPictures(null)).toBeNull();
    expect(onlyEmbeddedPictures("plan")).toBe("plan");
  });
});

describe("asJson", () => {
  it("gives an object used twice its own copy in each place", () => {
    const confidence = { level: "measured" };
    const plan = { walls: [{ confidence }, { confidence }] };
    const sent = asJson(plan);
    expect(sent).toEqual(plan);
    expect(sent.walls[0]?.confidence).not.toBe(sent.walls[1]?.confidence);
  });
});
