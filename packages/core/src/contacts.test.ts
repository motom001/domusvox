import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import {
  assignContact,
  cleanPhone,
  houseContacts,
  newContactId,
  parseContacts,
  phoneHref,
  putContact,
  refreshContacts,
  removeContact,
  unassignContact,
  type Contact,
} from "./contacts.ts";
import type { House } from "./model.ts";
import { parseHouse } from "./validate.ts";

const house = demo as unknown as House;
// Made-up numbers that reach no one.
const grid: Contact = {
  id: "contact-grid",
  kind: "company",
  name: "Netz AG",
  phone: "+49 000 0000 000", // pii-check: ignore (made up)
};
const sparky: Contact = {
  id: "contact-sparky",
  kind: "person",
  name: "Elektro Muster",
  phone: "0000 1111", // pii-check: ignore (made up)
};

describe("contacts (who to call)", () => {
  it("keeps a contact once per role and orders by role", () => {
    let next = assignContact(house, sparky, "electrician");
    next = assignContact(next, grid, "grid_operator");
    next = assignContact(next, grid, "grid_operator");
    expect(houseContacts(next).map((c) => [c.role, c.name])).toEqual([
      ["grid_operator", "Netz AG"],
      ["electrician", "Elektro Muster"],
    ]);
    const back = unassignContact(
      unassignContact(next, grid.id, "grid_operator"),
      sparky.id,
      "electrician",
    );
    expect(back.contacts).toBeUndefined();
  });

  it("a changed number reaches the home, a deleted contact stays in it", () => {
    const next = assignContact(house, grid, "grid_operator");
    const changed = putContact([grid], { ...grid, phone: "+49 000 0000 111" }); // pii-check: ignore (made up)
    expect(refreshContacts(next, changed).contacts?.[0]?.phone).toBe("+49 000 0000 111"); // pii-check: ignore (made up)
    expect(refreshContacts(next, [grid])).toBe(next);
    expect(refreshContacts(next, removeContact([grid], grid.id))).toBe(next);
  });

  it("the house with contacts is still a valid house", () => {
    const next = assignContact(house, grid, "grid_operator");
    expect(parseHouse(JSON.parse(JSON.stringify(next))).contacts).toHaveLength(1);
    expect(() =>
      parseHouse({
        ...next,
        contacts: [{ contactId: "x", role: "pilot", kind: "company", name: "A" }],
      }),
    ).toThrow(/role/);
  });

  it("reads the directory and leaves out what it cannot read", () => {
    expect(
      parseContacts([
        grid,
        { id: "BAD", kind: "company", name: "x" },
        { id: "a", kind: "robot", name: "y" },
        grid,
      ]),
    ).toEqual([grid]);
    expect(parseContacts("nonsense")).toEqual([]);
  });

  it("dials only what can be dialled", () => {
    expect(cleanPhone(" +49 (30) 123-45 ext<script>")).toBe("+49 (30) 123-45"); // pii-check: ignore (made up)
    expect(phoneHref("+49 (30) 123-45")).toBe("tel:+493012345"); // pii-check: ignore (made up)
    expect(phoneHref("12")).toBeUndefined();
    expect(phoneHref(undefined)).toBeUndefined();
  });

  it("finds a free id", () => {
    const values = [0, 0, 0.5];
    const id = newContactId([{ ...grid, id: "contact-000000" }], () => values.shift() ?? 0.5);
    expect(id).toMatch(/^contact-[a-z0-9]{6}$/);
    expect(id).not.toBe("contact-000000");
  });
});
