import { describe, expect, it } from "vitest";
import { houseToIfcx } from "./ifcx-house.ts";
import { ifcxToHouse } from "./ifcx-to-house.ts";
import type { House } from "./model.ts";
import {
  allTopics,
  BUILT_IN_TOPICS,
  editorTopics,
  houseTopics,
  MAX_TOPICS,
  parseTopicIds,
  setHouseTopics,
  shownTopics,
  topicOfView,
  topicsInUse,
  viewShown,
  type Topic,
} from "./topics.ts";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { parseHouse } from "./validate.ts";

const house: House = Object.fromEntries(
  Object.entries(parseHouse(demo)).filter(
    ([key]) => !["electrical", "network", "topics"].includes(key),
  ),
) as unknown as House;

describe("topics", () => {
  it("a new home shows no topic, so Mara sees none of it", () => {
    expect(houseTopics(house)).toEqual([]);
    expect(shownTopics(house, [])).toEqual([]);
    expect(viewShown("fuse-box", [])).toBe(false);
    expect(viewShown("plan-edit", [])).toBe(true);
  });

  it("shows topics for everyone and those switched on only for me", () => {
    const h = setHouseTopics(house, ["water", "nonsense"]);
    expect(h.topics).toEqual(["water"]);
    expect(shownTopics(h, ["electrical"]).map((t) => t.id)).toEqual(["electrical", "water"]);
    expect(viewShown("fuse-box", shownTopics(h, ["electrical"]))).toBe(true);
  });

  it("switching all off removes the field", () => {
    const h = setHouseTopics(setHouseTopics(house, ["gas"]), []);
    expect("topics" in h).toBe(false);
  });

  it("knows which topic a view belongs to", () => {
    expect(topicOfView("fuse-box")?.id).toBe("electrical");
    expect(topicOfView("packages")).toBeUndefined();
  });

  it("built-in topics fit the list and have unique ids", () => {
    expect(BUILT_IN_TOPICS.length).toBeLessThanOrEqual(MAX_TOPICS);
    expect(new Set(BUILT_IN_TOPICS.map((t) => t.id)).size).toBe(BUILT_IN_TOPICS.length);
  });

  it("a package adds a topic or extends a built-in one", () => {
    const garden: Topic = {
      id: "garden",
      name: { en: "Garden", de: "Garten" },
      about: "Irrigation",
      trades: ["water"],
      lineKinds: ["water"],
      catalogCategories: ["landscaping"],
      views: ["irrigation"],
      barControls: [],
      package: "garden",
    };
    const wifi = { ...BUILT_IN_TOPICS[4]!, views: ["network"], barControls: ["wifi"] };
    const all = allTopics([garden, wifi]);
    expect(all.map((t) => t.id)).toContain("garden");
    const network = all.find((t) => t.id === "network");
    expect(network?.barControls).toEqual(["wifi"]);
    expect(network?.views).toEqual(["network"]);
    expect(all.filter((t) => t.id === "network")).toHaveLength(1);
  });

  it("gives the editor names in the person's language", () => {
    const [e] = editorTopics(shownTopics(house, ["electrical"]), "de");
    expect(e).toMatchObject({
      id: "electrical",
      name: "Elektrik",
      lineKinds: ["electrical", "conduit"],
    });
  });

  it("notices topics already in use", () => {
    const h = {
      ...house,
      network: { devices: [{ id: "net-1", kind: "router", name: "Router" }], links: [] },
    } as unknown as House;
    expect(topicsInUse(h)).toEqual(["network"]);
  });

  it("reads stored ids safely", () => {
    expect(parseTopicIds(["water", "water", 3, "Bad Id"])).toEqual(["water"]);
    expect(parseTopicIds("x")).toEqual([]);
  });

  it("survives the trip through IFCX", () => {
    const h = setHouseTopics(house, ["electrical", "network"]);
    const back = ifcxToHouse(Object.values(houseToIfcx(h)));
    expect(back.topics).toEqual(["electrical", "network"]);
  });

  it("is checked by the house validation", () => {
    expect(() => parseHouse({ ...house, topics: ["Bad Id"] })).toThrow(/topics/);
  });
});
