import type { AddressBook, Contact, ContactDetails, ContactEntry, PostalAddress } from "@dockpost/sdk";

/** The form's fields; the birthday is split because it may lack the year. */
export interface Fields {
  name: string;
  given: string;
  surname: string;
  company: string;
  jobTitle: string;
  emails: ContactEntry[];
  phones: ContactEntry[];
  addresses: PostalAddress[];
  day: string;
  month: string;
  year: string;
  notes: string;
}

export const blank = (): Fields => ({
  name: "",
  given: "",
  surname: "",
  company: "",
  jobTitle: "",
  emails: [{ label: "home", value: "" }],
  phones: [{ label: "mobile", value: "" }],
  addresses: [],
  day: "",
  month: "",
  year: "",
  notes: "",
});

export function fieldsOf(contact: Contact): Fields {
  const { name, given, surname, company, jobTitle, notes } = contact;
  const [, year = "", month = "", day = ""] = /^(\d{4}|-)-(\d\d)-(\d\d)$/.exec(contact.birthday) ?? [];
  const copy = <T extends object>(entries: T[]) => entries.map((entry) => ({ ...entry }));
  return {
    ...{ name, given, surname, company, jobTitle, notes },
    emails: copy(contact.emails),
    phones: copy(contact.phones),
    addresses: copy(contact.addresses),
    day: day && String(Number(day)),
    month: month && String(Number(month)),
    year: year === "-" ? "" : year,
  };
}

/** The birthday as the contract writes it, empty for none, or null for a day that does not exist. */
export function birthday({ day, month, year }: Pick<Fields, "day" | "month" | "year">): string | null {
  if (!day && !month && !year) return "";
  // A leap year, so that 29 February is fine without a year.
  const [y, m, d] = [year ? Number(year) : 2000, Number(month), Number(day)];
  const date = new Date(Date.UTC(2000, 0, 1));
  date.setUTCFullYear(y, m - 1, d);
  const exists = m > 0 && y > 0 && y < 10_000 && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
  const two = (n: number) => String(n).padStart(2, "0");
  return exists ? `${year ? String(y).padStart(4, "0") : "-"}-${two(m)}-${two(d)}` : null;
}

const PARTS = ["street", "postcode", "town", "region", "country"] as const;

/** An address as lines, in the order most of the world writes it. */
export const addressLines = (a: PostalAddress) =>
  [a.street, [a.postcode, a.town].filter(Boolean).join(" "), a.region, a.country].filter(Boolean);

const tidy = (fields: Fields): Required<ContactDetails> => ({
  name: fields.name.trim(),
  given: fields.given.trim(),
  surname: fields.surname.trim(),
  company: fields.company.trim(),
  jobTitle: fields.jobTitle.trim(),
  emails: fields.emails.map((e) => ({ ...e, value: e.value.trim() })).filter((e) => e.value),
  phones: fields.phones.map((p) => ({ ...p, value: p.value.trim() })).filter((p) => p.value),
  addresses: fields.addresses
    .map((a) => ({ ...a, ...Object.fromEntries(PARTS.map((part) => [part, a[part].trim()])) }))
    .filter((a) => PARTS.some((part) => a[part])),
  birthday: birthday(fields) ?? "",
  notes: fields.notes.trim(),
});

/** Only what the user changed, so that a change elsewhere to another field survives. */
export function changes(before: Fields, after: Fields): ContactDetails {
  const [old, now] = [tidy(before), tidy(after)];
  const changed = (Object.keys(now) as (keyof ContactDetails)[]).filter((key) => JSON.stringify(old[key]) !== JSON.stringify(now[key]));
  return Object.fromEntries(changed.map((key) => [key, now[key]]));
}

export function identifies(fields: Fields): boolean {
  const { name, given, surname, company, emails } = tidy(fields);
  return Boolean(name || given || surname || company || emails.length);
}

/** What the list calls a contact, or nothing. */
export const titleOf = (c: Pick<Contact, "name" | "company" | "emails">) => c.name || c.company || c.emails[0]?.value || "";

export function initials(title: string): string {
  const words = title.split(/\s+/).filter((word) => /^\p{L}/u.test(word));
  const picked = words.length > 1 ? [words[0]!, words.at(-1)!] : words;
  return picked.map((word) => [...word][0]!.toLocaleUpperCase()).join("");
}

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** The contacts that hold every word of the query somewhere; numbers match however they are spaced. */
export function matching(contacts: Contact[], query: string): Contact[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  const digits = /^[\d\s()+/.-]+$/.test(query) ? query.replace(/\D/g, "") : "";
  if (!words.length) return contacts;
  return contacts.filter((c) => {
    if (digits && c.phones.some((p) => p.value.replace(/\D/g, "").includes(digits))) return true;
    const text = plain([c.name, c.company, c.jobTitle, c.notes, ...c.emails.map((e) => e.value), ...c.addresses.flatMap(addressLines)].join("\n"));
    return words.every((word) => text.includes(word));
  });
}

/** The books a new contact can go to, the default first. */
export const writable = (books: AddressBook[]) =>
  books.filter((b) => !b.readOnly).sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
