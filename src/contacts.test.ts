import type { Contact } from "@dockpost/sdk";
import { describe, expect, it } from "vitest";

import { birthday, blank, changes, fieldsOf, identifies, initials, matching, titleOf, writable } from "./contacts";

const contact = (more: Partial<Contact> = {}): Contact => ({
  account: "a1",
  id: "c1",
  book: "b1",
  more: false,
  name: "Zoë Example",
  given: "Zoë",
  surname: "Example",
  company: "Example Ltd",
  jobTitle: "",
  emails: [{ id: "e1", label: "work", value: "zoe@example.com" }],
  phones: [{ id: "p1", label: "mobile", value: "+44 20 7946 0958" }],
  addresses: [{ id: "x", label: "home", street: "1 High Street", postcode: "AB1", town: "Aberdeen", region: "", country: "" }],
  birthday: "--02-29",
  notes: "",
  ...more,
});

describe("a change", () => {
  it("names only the fields the user changed, and keeps the entries' ids", () => {
    const before = fieldsOf(contact());
    const after = fieldsOf(contact());
    expect(changes(before, after)).toEqual({});

    after.emails.push({ label: "home", value: " z@example.org " }, { label: "home", value: "  " });
    expect(changes(before, after)).toEqual({
      emails: [
        { id: "e1", label: "work", value: "zoe@example.com" },
        { label: "home", value: "z@example.org" },
      ],
    });
  });

  it("can empty a field", () => {
    const after = { ...fieldsOf(contact()), company: " ", day: "", month: "" };
    expect(changes(fieldsOf(contact()), after)).toEqual({ company: "", birthday: "" });
  });
});

describe("a birthday", () => {
  it.each([
    [{ day: "29", month: "2", year: "" }, "--02-29"],
    [{ day: "3", month: "11", year: "1980" }, "1980-11-03"],
    [{ day: "", month: "", year: "" }, ""],
    [{ day: "29", month: "2", year: "1981" }, null],
    [{ day: "31", month: "4", year: "" }, null],
    [{ day: "", month: "4", year: "" }, null],
    [{ day: "4", month: "", year: "" }, null],
  ])("%o is %s", (parts, expected) => expect(birthday(parts)).toBe(expected));

  it("survives the form", () => {
    for (const day of ["--02-29", "1980-11-03", ""]) expect(birthday(fieldsOf(contact({ birthday: day })))).toBe(day);
  });
});

describe("the search", () => {
  const all = [contact(), contact({ id: "c2", name: "Joe", company: "", emails: [], phones: [], addresses: [] })];
  it.each([
    ["zoe", 1],
    ["EXAMPLE ltd", 1],
    ["aberdeen", 1],
    ["2079460958", 1],
    ["zoe joe", 0],
    ["", 2],
  ])("finds %s", (query, count) => expect(matching(all, query)).toHaveLength(count));
});

it("needs a name, a company or an email address", () => {
  expect(identifies(blank())).toBe(false);
  expect(identifies({ ...blank(), notes: "x" })).toBe(false);
  expect(identifies({ ...blank(), emails: [{ label: "home", value: "a@example.com" }] })).toBe(true);
});

it("shows a contact without a name by its company or address", () => {
  expect(titleOf(contact({ name: "" }))).toBe("Example Ltd");
  expect(titleOf(contact({ name: "", company: "" }))).toBe("zoe@example.com");
  expect([initials("Zoë van Example"), initials("joe"), initials("(+44)")]).toEqual(["ZE", "J", ""]);
});

it("puts new contacts into the default book, never into a read-only one", () => {
  const book = (id: string, isDefault: boolean, readOnly: boolean) => ({ account: "a1", id, name: id, isDefault, readOnly });
  expect(writable([book("shared", true, true), book("other", false, false), book("own", true, false)]).map((b) => b.id)).toEqual(["own", "other"]);
});
