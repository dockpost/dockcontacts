<script lang="ts">
  import { Button, Toast } from "@dockpost/components";
  import { type Action, type AddressBook, type Command, type Contact, type Dockpost, type EmailData } from "@dockpost/sdk";
  import { onMount, tick } from "svelte";

  import { addressLines, birthday, blank, changes, type Fields, fieldsOf, identifies, initials, matching, titleOf, writable } from "./contacts";
  import { errorMessage, lang, t } from "./i18n.svelte";

  let { dockpost }: { dockpost: Dockpost } = $props();

  let books: AddressBook[] = $state([]);
  let contacts: Contact[] = $state([]);
  let loaded = $state(false);
  let query = $state("");
  let current: string | null = $state(null);
  /** The open form; without a contact it makes a new one. */
  let form = $state<{ contact: Contact | null; before: Fields; fields: Fields; book: string } | null>(null);
  let asking = $state(false);
  let saving = 0;
  let writing: Action | null = $state(null);
  let error: string | null = $state(null);
  let problem: string | null = $state(null);
  let toast: string | null = $state(null);
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let search: HTMLInputElement | undefined = $state();
  let first: HTMLInputElement | undefined = $state();

  const keyOf = (c: { account: string; id: string }) => `${c.account}\n${c.id}`;
  const visible = $derived(matching(contacts, query));
  const open = $derived(contacts.find((c) => keyOf(c) === current) ?? null);
  const targets = $derived(writable(books));
  const bookOf = (c: Contact) => books.find((b) => b.account === c.account && b.id === c.book);
  const editable = $derived(open !== null && !bookOf(open)?.readOnly);
  const nameOf = (c: Contact) => titleOf(c) || t("unnamed");
  /** A server that knows only the full name keeps it in one field. */
  const wholeName = $derived(Boolean(form?.before.name && !form.before.given && !form.before.surname));

  async function load() {
    try {
      const [b, c] = await Promise.all([dockpost.contacts.books(), dockpost.contacts.contacts()]);
      // What is being saved is shown already; the core's list may not have it yet.
      if (saving) return;
      books = b;
      contacts = c;
      error = null;
    } catch (e) {
      error = errorMessage(e);
    }
    loaded = true;
  }

  function notify(text: string) {
    toast = text;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toast = null), 4000);
  }

  async function show(key: string) {
    current = key;
    form = null;
    asking = false;
    await tick();
    document.getElementById(`c-${key}`)?.scrollIntoView({ block: "nearest" });
  }

  async function edit(contact: Contact | null, fields = contact ? fieldsOf(contact) : blank(), before = contact ? fieldsOf(contact) : blank()) {
    const target = targets[0];
    if (!contact && !target) return;
    asking = false;
    problem = null;
    form = { contact, before, fields, book: contact ? "" : keyOf(target!) };
    await tick();
    first?.focus();
  }

  /** Shows the change at once, tells the server, and brings the form back if it refuses. */
  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (!form) return;
    const { contact, before, fields, book } = $state.snapshot(form) as NonNullable<typeof form>;
    if (!identifies(fields)) return void (problem = t("form.needsName"));
    if (birthday(fields) === null) return void (problem = t("form.badBirthday"));
    const change = changes(before, fields);
    form = null;
    error = null;
    if (!Object.keys(change).length) return;
    const parts = change.given !== undefined || change.surname !== undefined;
    const name = parts ? `${fields.given.trim()} ${fields.surname.trim()}`.trim() : (change.name ?? contact?.name ?? "");
    let failed: unknown = null;
    saving++;
    try {
      if (contact) {
        contacts = contacts.map((c) => (keyOf(c) === keyOf(contact) ? { ...c, ...change, name } : c));
        await dockpost.contacts.update({ account: contact.account, id: contact.id, contact: change });
      } else {
        const target = targets.find((b) => keyOf(b) === book);
        if (!target) return;
        const id = `saving-${Date.now()}`;
        const shown: Contact = { ...EMPTY, ...change, name, id, account: target.account, book: target.id };
        contacts = [...contacts, shown];
        current = keyOf(shown);
        const saved = await dockpost.contacts.create({ account: target.account, book: target.id, contact: change });
        if (current === keyOf(shown)) current = keyOf({ account: target.account, id: saved.id });
        contacts = contacts.map((c) => (c.id === id ? { ...c, id: saved.id } : c));
      }
    } catch (e) {
      failed = e;
    } finally {
      saving--;
    }
    await load();
    if (failed) {
      error = errorMessage(failed);
      // What was typed is not lost, unless the user went on to something else.
      if (!form) await edit(contact, fields, before);
    }
  }

  const EMPTY: Contact = {
    ...{ account: "", id: "", book: "", more: false, name: "", given: "", surname: "", company: "", jobTitle: "" },
    ...{ emails: [], phones: [], addresses: [], birthday: "", notes: "" },
  };

  async function remove(contact: Contact) {
    asking = false;
    const at = visible.findIndex((c) => keyOf(c) === keyOf(contact));
    const next = visible[at + 1] ?? visible[at - 1];
    current = next ? keyOf(next) : null;
    contacts = contacts.filter((c) => keyOf(c) !== keyOf(contact));
    let failed: unknown = null;
    saving++;
    try {
      await dockpost.contacts.remove({ account: contact.account, id: contact.id });
      notify(t("toast.removed"));
    } catch (e) {
      failed = e;
    } finally {
      saving--;
    }
    await load();
    if (failed) error = errorMessage(failed);
  }

  function write(contact: Contact, email = contact.emails[0]?.value) {
    if (!writing || !email) return;
    dockpost.actions.invoke(writing, { name: contact.name || null, email }).catch((e) => (error = errorMessage(e)));
  }

  /** The sender of another view's email: their contact, or a new one to confirm. */
  async function fromEmail({ from: [sender] }: EmailData) {
    if (!sender) return;
    if (!loaded) await load();
    const known = contacts.find((c) => c.emails.some((e) => e.value.toLowerCase() === sender.email.toLowerCase()));
    query = "";
    if (known) return show(keyOf(known));
    if (!targets.length) return void (error = t("noBook"));
    const words = (sender.name ?? "").trim().split(/\s+/);
    const surname = words.length > 1 ? words.pop()! : "";
    await edit(null, { ...blank(), given: words.join(" "), surname, emails: [{ label: "other", value: sender.email }] });
  }

  function step(by: 1 | -1) {
    const index = visible.findIndex((c) => keyOf(c) === current);
    const next = visible[index === -1 ? 0 : index + by];
    if (next) void show(keyOf(next));
  }

  const actions: Record<string, { key: string; run: () => unknown }> = {
    new: { key: "N", run: () => edit(null) },
    search: { key: "/", run: () => search?.focus() },
    next: { key: "J", run: () => step(1) },
    previous: { key: "K", run: () => step(-1) },
    edit: { key: "E", run: () => open && editable && edit(open) },
    write: { key: "W", run: () => open && write(open) },
  };
  const keys: Record<string, string> = { ArrowDown: "next", ArrowUp: "previous" };
  for (const [id, action] of Object.entries(actions)) keys[action.key.toLowerCase()] = id;

  function onkeydown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      if (form) form = null;
      else if (asking) asking = false;
      else query = "";
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey || form) return;
    const target = event.target as HTMLElement;
    const arrow = event.key.startsWith("Arrow");
    if (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) && !(arrow && target === search)) return;
    const id = keys[event.key.length === 1 ? event.key.toLowerCase() : event.key];
    if (!id) return;
    event.preventDefault();
    void actions[id]?.run();
  }

  onMount(() => {
    void load();
    const register = () => {
      dockpost.actions
        .list("address")
        .then(([action]) => (writing = action ?? null))
        .catch(() => {});
      const commands: Command[] = Object.entries(actions).map(([id, a]) => ({ id, title: t(`command.${id}`), shortcut: a.key }));
      dockpost.shell.commands(commands).catch((e) => (error = errorMessage(e)));
    };
    register();
    const offs = [
      dockpost.on("language", register),
      dockpost.on("contacts.synced", () => void load()),
      dockpost.on("command", ({ id }) => void actions[id]?.run()),
      dockpost.on("action", ({ id, data }) => {
        if (id === "add-sender") void fromEmail(data as EmailData);
      }),
      dockpost.on("show", async (data) => {
        if (data.kind !== "contact") return;
        if (!loaded) await load();
        query = "";
        await show(keyOf(data.contact));
      }),
    ];
    return () => offs.forEach((off) => off());
  });

  const months = $derived(
    Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(2000, i, 1)).toLocaleDateString(lang.current, { month: "long", timeZone: "UTC" })),
  );
  function birthdayText(text: string): string {
    const year = !text.startsWith("--");
    const date = new Date(`${year ? text : `2000${text.slice(1)}`}T00:00Z`);
    return date.toLocaleDateString(lang.current, { day: "numeric", month: "long", timeZone: "UTC", ...(year && { year: "numeric" }) });
  }
</script>

<svelte:window {onkeydown} />

<div class="app">
  <aside aria-label={t("title")}>
    <div class="top">
      <div class="new"><Button variant="primary" disabled={!targets.length} title="{t('new')} (N)" onclick={() => edit(null)}>{t("new")}</Button></div>
      <input bind:this={search} bind:value={query} type="search" placeholder="{t('search')} (/)" aria-label={t("search")} />
    </div>
    {#if !loaded}
      <div aria-busy="true">{#each { length: 8 } as _, i (i)}<div class="skeleton"><span></span><i style:width="{45 + ((i * 17) % 40)}%"></i></div>{/each}</div>
    {:else if !visible.length}
      <p class="muted pad">{t(contacts.length ? "noMatch" : "empty")}</p>
    {/if}
    <ul>
      {#each visible as contact (keyOf(contact))}
        <li>
          <button id="c-{keyOf(contact)}" class="entry" class:active={current === keyOf(contact)} aria-current={current === keyOf(contact)} onclick={() => show(keyOf(contact))}>
            <span class="avatar" aria-hidden="true">{initials(nameOf(contact))}</span>
            <span class="text">
              <span class="name">{nameOf(contact)}</span>
              {#if contact.name && (contact.company || contact.emails.length)}<span class="second">{contact.company || contact.emails[0]?.value}</span>{/if}
            </span>
          </button>
        </li>
      {/each}
    </ul>
  </aside>

  <main>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    {#if form}
      {@const f = form.fields}
      <form onsubmit={save} aria-label={form.contact ? nameOf(form.contact) : t("new")}>
        <h1>{form.contact ? nameOf(form.contact) : t("new")}</h1>
        {#if wholeName}
          <label><span>{t("field.name")}</span><input bind:this={first} bind:value={f.name} /></label>
        {:else}
          <label><span>{t("field.given")}</span><input bind:this={first} bind:value={f.given} /></label>
          <label><span>{t("field.surname")}</span><input bind:value={f.surname} /></label>
        {/if}
        <label><span>{t("field.company")}</span><input bind:value={f.company} /></label>
        <label><span>{t("field.jobTitle")}</span><input bind:value={f.jobTitle} /></label>
        {#each [{ kind: "emails", labels: ["home", "work", "other"], type: "email" }, { kind: "phones", labels: ["mobile", "home", "work", "other"], type: "tel" }] as const as group (group.kind)}
          <div class="group" role="group" aria-label={t(`field.${group.kind}`)}>
            <span>{t(`field.${group.kind}`)}</span>
            <div class="entries">
              {#each f[group.kind] as entry, i (entry)}
                <div class="row">
                  <select bind:value={entry.label} aria-label={t("form.kind")}>
                    {#each group.labels as label (label)}<option value={label}>{t(`kind-${label}`)}</option>{/each}
                  </select>
                  <input type={group.type} bind:value={entry.value} aria-label={t(`field.${group.kind}`)} />
                  <Button type="button" variant="quiet" aria-label={t("form.drop", { value: entry.value })} title={t("form.drop", { value: entry.value })} onclick={() => f[group.kind].splice(i, 1)}>✕</Button>
                </div>
              {/each}
              <Button type="button" variant="quiet" onclick={() => f[group.kind].push({ label: group.labels[0], value: "" })}>+ {t(`form.add.${group.kind}`)}</Button>
            </div>
          </div>
        {/each}
        <div class="group" role="group" aria-label={t("field.addresses")}>
          <span>{t("field.addresses")}</span>
          <div class="entries">
            {#each f.addresses as address, i (address)}
              <div class="row">
                <select bind:value={address.label} aria-label={t("form.kind")}>
                  {#each ["home", "work", "other"] as label (label)}<option value={label}>{t(`kind-${label}`)}</option>{/each}
                </select>
                <div class="postal">
                  {#each ["street", "postcode", "town", "region", "country"] as const as part (part)}
                    <input class={part} bind:value={address[part]} placeholder={t(`address.${part}`)} aria-label={t(`address.${part}`)} />
                  {/each}
                </div>
                <Button type="button" variant="quiet" aria-label={t("form.drop", { value: address.street })} title={t("form.drop", { value: address.street })} onclick={() => f.addresses.splice(i, 1)}>✕</Button>
              </div>
            {/each}
            <Button type="button" variant="quiet" onclick={() => f.addresses.push({ label: "home", street: "", postcode: "", town: "", region: "", country: "" })}>+ {t("form.add.addresses")}</Button>
          </div>
        </div>
        <div class="group" role="group" aria-label={t("field.birthday")}>
          <span>{t("field.birthday")}</span>
          <div class="row">
            <input class="number" inputmode="numeric" maxlength="2" bind:value={f.day} placeholder={t("form.day")} aria-label={t("form.day")} />
            <select bind:value={f.month} aria-label={t("form.month")}>
              <option value="">{t("form.month")}</option>
              {#each months as month, i (i)}<option value={String(i + 1)}>{month}</option>{/each}
            </select>
            <input class="number" inputmode="numeric" maxlength="4" bind:value={f.year} placeholder={t("form.year")} aria-label={t("form.year")} />
          </div>
        </div>
        <label class="top-label"><span>{t("field.notes")}</span><textarea rows="4" bind:value={f.notes}></textarea></label>
        {#if !form.contact && targets.length > 1}
          <label>
            <span>{t("field.book")}</span>
            <select bind:value={form.book}>{#each targets as book (keyOf(book))}<option value={keyOf(book)}>{book.name}</option>{/each}</select>
          </label>
        {/if}
        {#if problem}<p class="error" role="alert">{problem}</p>{/if}
        <footer>
          <Button type="button" onclick={() => (form = null)}>{t("form.cancel")}</Button>
          <Button type="submit" variant="primary">{t("form.save")}</Button>
        </footer>
      </form>
    {:else if open}
      {@const contact = open}
      <article aria-label={nameOf(contact)}>
        <header>
          <span class="avatar big" aria-hidden="true">{initials(nameOf(contact))}</span>
          <div class="text">
            <h1>{nameOf(contact)}</h1>
            {#if contact.jobTitle || (contact.company && contact.name)}
              <p class="muted">{[contact.jobTitle, contact.name && contact.company].filter(Boolean).join(" · ")}</p>
            {/if}
          </div>
          {#if editable && !contact.id.startsWith("saving-")}
            <Button title="{t('edit')} (E)" onclick={() => edit(contact)}>{t("edit")}</Button>
            <Button variant="quiet" onclick={() => (asking = true)}>{t("form.remove")}</Button>
          {/if}
        </header>
        {#if asking}
          <div class="ask" role="alertdialog" aria-label={t("remove.ask", { name: nameOf(contact) })}>
            <span>{t("remove.ask", { name: nameOf(contact) })}</span>
            <Button onclick={() => (asking = false)}>{t("form.cancel")}</Button>
            <Button variant="primary" onclick={() => remove(contact)}>{t("form.remove")}</Button>
          </div>
        {/if}
        <dl>
          {#each contact.emails as email, i (i)}
            <dt>{t(`kind-${email.label}`)}</dt>
            <dd>
              {#if writing}<button class="link" title={t("write")} onclick={() => write(contact, email.value)}>{email.value}</button>{:else}{email.value}{/if}
            </dd>
          {/each}
          {#each contact.phones as phone, i (i)}
            <dt>{t(`kind-${phone.label}`)}</dt>
            <dd>{phone.value}</dd>
          {/each}
          {#each contact.addresses as address, i (i)}
            <dt>{t(`kind-${address.label}`)}</dt>
            <dd>{#each addressLines(address) as line, n (n)}<div>{line}</div>{/each}</dd>
          {/each}
          {#if contact.birthday}
            <dt>{t("field.birthday")}</dt>
            <dd>{birthdayText(contact.birthday)}</dd>
          {/if}
          {#if contact.notes}
            <dt>{t("field.notes")}</dt>
            <dd class="notes">{contact.notes}</dd>
          {/if}
          {#if books.length > 1 && bookOf(contact)}
            <dt>{t("field.book")}</dt>
            <dd>{bookOf(contact)?.name}</dd>
          {/if}
        </dl>
        {#if contact.more}<p class="muted">{t("more")}</p>{/if}
        {#if !editable}<p class="muted">{t("readOnly")}</p>{/if}
      </article>
    {:else if loaded && contacts.length}
      <p class="muted choose">{t("choose")}</p>
    {/if}
  </main>
</div>

{#if toast}<Toast>{toast}</Toast>{/if}

<style>
  .app {
    height: 100vh;
    display: flex;
  }
  aside {
    width: 240px;
    box-sizing: border-box;
    flex: none;
    border-right: 1px solid var(--line);
    background: var(--surface);
    overflow: auto;
  }
  .top {
    position: sticky;
    top: 0;
    z-index: 1;
    display: grid;
    padding: 12px 10px;
    background: var(--surface);
  }
  .new {
    display: grid;
    margin: 0 4px 14px;
  }
  .top input {
    margin: 0 4px;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0 10px 14px;
  }
  li {
    content-visibility: auto;
    contain-intrinsic-height: auto 50px;
  }
  .entry {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 50px;
    padding: 6px 8px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .entry:hover {
    background: var(--hover);
  }
  .entry.active {
    background: color-mix(in srgb, var(--accent) 18%, transparent);
    box-shadow: inset 3px 0 var(--accent);
  }
  .entry.active .name {
    font-weight: 600;
  }
  .avatar {
    flex: none;
    width: 34px;
    height: 34px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: color-mix(in srgb, var(--accent) 16%, var(--paper));
    color: var(--ink);
    font-size: 12px;
    font-weight: 600;
  }
  .avatar.big {
    width: 56px;
    height: 56px;
    font-size: 19px;
  }
  .text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .name,
  .second {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .second {
    font-size: 12px;
    color: var(--muted);
  }
  .skeleton {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 18px;
  }
  .skeleton span,
  .skeleton i {
    background: var(--hover);
    animation: pulse 1.2s ease-in-out infinite alternate;
  }
  .skeleton span {
    width: 34px;
    height: 34px;
    border-radius: 50%;
  }
  .skeleton i {
    height: 11px;
    border-radius: 6px;
  }
  @keyframes pulse {
    to {
      opacity: 0.45;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .skeleton span,
    .skeleton i {
      animation: none;
    }
  }
  main {
    flex: 1;
    min-width: 0;
    overflow: auto;
    padding: 20px 24px;
  }
  article,
  form {
    max-width: 620px;
  }
  header {
    display: flex;
    align-items: center;
    gap: 14px;
  }
  h1 {
    margin: 0;
    font-size: 19px;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  header p {
    margin: 2px 0 0;
  }
  dl {
    display: grid;
    grid-template-columns: minmax(80px, max-content) 1fr;
    gap: 10px 18px;
    margin: 24px 0;
  }
  dt {
    color: var(--muted);
  }
  dd {
    margin: 0;
    overflow-wrap: anywhere;
    user-select: text;
  }
  .notes {
    white-space: pre-wrap;
  }
  .link {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--accent);
    font: inherit;
    text-align: left;
    overflow-wrap: anywhere;
    cursor: pointer;
  }
  .link:hover {
    text-decoration: underline;
  }
  .ask {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 16px;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: var(--surface);
  }
  .ask span {
    flex: 1;
  }
  form {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  form > label,
  .group {
    display: grid;
    grid-template-columns: 120px minmax(0, 1fr);
    align-items: center;
    gap: 10px;
    margin: 0;
    padding: 0;
    border: 0;
  }
  form > label > span,
  .group > span {
    color: var(--muted);
  }
  .group,
  .top-label {
    align-items: start;
  }
  .group > span,
  .top-label > span {
    margin-top: 7px;
  }
  .entries {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
  }
  .row {
    width: 100%;
    display: flex;
    align-items: flex-start;
    gap: 6px;
  }
  .row > input:not(.number) {
    flex: 1;
  }
  .number {
    width: 64px;
  }
  .postal {
    flex: 1;
    min-width: 0;
    display: grid;
    grid-template-columns: 90px 1fr;
    gap: 6px;
  }
  .street,
  .region,
  .country {
    grid-column: 1 / -1;
  }
  input,
  select,
  textarea {
    min-width: 0;
    box-sizing: border-box;
    font: inherit;
    color: var(--ink);
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 7px 10px;
  }
  /* WebKit makes a select taller than the field beside it. */
  form input,
  select {
    height: 36px;
    padding-block: 0;
  }
  .top input {
    background: var(--paper);
  }
  footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
  .muted {
    color: var(--muted);
  }
  .pad {
    padding: 0 18px;
  }
  .choose {
    height: 100%;
    margin: 0;
    display: grid;
    place-items: center;
  }
  .error {
    margin: 0 0 12px;
    color: var(--danger, #c0392b);
  }
</style>
