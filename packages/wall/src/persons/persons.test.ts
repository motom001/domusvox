import type { PersonInfo } from "@domusvox/hub";
import { describe, expect, it } from "vitest";
import { createTranslator } from "../i18n/index.ts";
import { groups } from "./Account.tsx";
import { afterSignIn, linkFromHash } from "./Login.tsx";
import { homeOfPerson, waysIn } from "./Persons.tsx";

const t = createTranslator("en");

const person = (change: Partial<PersonInfo> = {}): PersonInfo => ({
  id: "p1",
  name: "Ben",
  role: "setup",
  created: "2026-12-09T12:00:00Z",
  password: false,
  totp: false,
  recoveryLeft: 0,
  passkeys: [],
  ...change,
});

describe("person accounts in the views (#683)", () => {
  it("reads the setup link from the address, never from the query", () => {
    expect(linkFromHash("#link=dvxl_abc")).toBe("dvxl_abc");
    expect(linkFromHash("")).toBe("");
  });

  it("leads a person who sets up without a second factor to add one", () => {
    expect(afterSignIn({ person: person({ password: true }), role: "switch" })).toBe(
      "./account.html#second",
    );
    expect(afterSignIn({ person: person({ password: true, totp: true }), role: "setup" })).toBe(
      "./",
    );
    expect(afterSignIn({ person: person({ role: "view", password: true }), role: "view" })).toBe(
      "./",
    );
  });

  it("says in words how a person signs in", () => {
    expect(waysIn(person({ linkUntil: "2026-12-10T12:00:00Z" }), t)).toBe("setup link open");
    expect(waysIn(person(), t)).toBe("not set up");
    expect(
      waysIn(
        person({
          password: true,
          totp: true,
          passkeys: [{ id: "k", name: "Laptop", created: "x" }],
        }),
        t,
      ),
    ).toBe("1 passkey · password · app");
  });

  it("knows the home of a person, from their flats first", () => {
    expect(homeOfPerson(person())).toBeUndefined();
    expect(homeOfPerson(person({ home: "a" }))).toBe("a");
    expect(homeOfPerson(person({ home: "a", scope: { home: "b", zones: [] } }))).toBe("b");
  });

  it("shows keys in groups of four", () => {
    expect(groups("KMFDAKEZHYNY")).toBe("KMFD AKEZ HYNY");
  });
});
