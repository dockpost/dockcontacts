# Dockcontacts

The contacts view of [Dockpost](https://github.com/dockpost/dockpost), the open-source,
add-on based mail client: every address book of every account in one list with a search,
adding, editing and deleting contacts (name, company, email addresses, phone numbers, postal
addresses, birthday, notes), writing to one, adding the sender of an email, keyboard shortcuts
(N, /, J/K, E, W).

A change sends only the fields the user changed. What the server knows beyond them, such as a
photo, stays ([ADR 25](https://github.com/dockpost/dockpost/blob/main/docs/decisions/0025-contacts-are-a-contract-of-their-own.md)).

It fills Dockpost's `contacts.view` slot as add-on `dockpost.contacts`, and talks to
Dockpost only through the public [SDK](https://www.npmjs.com/package/@dockpost/sdk) and
[components](https://www.npmjs.com/package/@dockpost/components).

## Install

Dockpost offers it under Add-ons → Available add-ons.

## Development

```sh
npm ci
npm run check && npm test && npm run build   # what CI runs; the add-on lands in dist/
```

To try a change, run a development build of Dockpost with this add-on's `dist/` (see the
Development section of Dockpost's README). A released Dockpost installs a `dockpost.*` add-on
only when it is signed with the project key, so a package built here does not install there.

## Releasing

1. Set `version` in `addon.toml` and commit it.
2. Tag the commit `v` plus that version and push the tag.
3. `.github/workflows/release.yml` builds the add-on, signs it with Dockpost's project
   key (the Actions secret `ADDON_SIGNING_KEY`) and publishes it as a release. Its
   summary shows the version's entry: add it under `dockpost.contacts` in Dockpost's
   `registry/v2/index.json` in a pull request.

## Licence

[MPL-2.0](LICENSE).
