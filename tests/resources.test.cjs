const assert = require("node:assert/strict");
const { webcrypto } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function fixture(initial = {}, page = {}) {
  const storage = structuredClone(initial);
  const context = vm.createContext({
    URL, crypto: webcrypto,
    chrome: { storage: { local: {
      get: async key => structuredClone(key ? { [key]: storage[key] } : storage),
      set: async entries => Object.assign(storage, structuredClone(entries)),
      remove: async key => { delete storage[key]; }
    } } },
    fetch() { assert.fail("Unexpected network access"); },
    ...page
  });
  for (const file of ["card-storage.js", "resource-manager.js", "metadata-extractor.js"]) {
    vm.runInContext(readFileSync(join(__dirname, "..", file), "utf8"), context);
  }
  return { storage, run: code => vm.runInContext(code, context) };
}

test("legacy entries keep identity, notes, type and meaning of status", async () => {
  const original = { id: "old", title: "Kafka", status: "done", type: "Notion", note: "Mes notes", createdAt: 100 };
  const { run, storage } = fixture({ "card:old": original });
  const card = await run('resourceManager.get("old")');
  assert.equal(card.status, "COMPLETED");
  assert.equal(card.type, original.type);
  assert.deepEqual(storage["card:old"], original);
  const updated = await run('resourceManager.update("old", { title: "Guide Kafka", priority: "HIGH" })');
  assert.equal(updated.note, original.note);
  assert.equal(updated.createdAt, original.createdAt);
  assert.equal(updated.schemaVersion, 2);
  assert.equal(run('readResource({ status: "pending" }).status'), "INBOX");
});

test("create without a URL, reopen, change status and favorite, archive, restore and delete offline", async () => {
  const { run, storage } = fixture();
  const created = await run('resourceManager.create({ title: "Une idée", type: "PROJECT_IDEA" })');
  const reopened = fixture(storage).run;
  const card = await reopened(`resourceManager.get("${created.id}")`);
  assert.equal(card.status, "INBOX");
  assert.equal(card.link, "");
  await run(`resourceManager.update("${card.id}", { favorite: true, status: "IN_PROGRESS" })`);
  const archived = await run(`resourceManager.get("${card.id}").then(card => resourceManager.archive(card))`);
  assert.equal(archived.status, "ARCHIVED");
  const restored = await run(`resourceManager.get("${card.id}").then(card => resourceManager.restore(card))`);
  assert.equal(restored.status, "IN_PROGRESS");
  assert.equal(restored.favorite, true);
  await run(`resourceManager.recordAccess("${card.id}")`);
  assert.ok(storage["card:" + card.id].lastViewedAt);
  await run(`resourceManager.remove("${card.id}")`);
  assert.equal(await run(`resourceManager.get("${card.id}")`), null);
});

test("detect types, remove tracking only, find duplicates and parse mixed imports", () => {
  const { run } = fixture();
  for (const [url, type] of [
    ["https://youtu.be/demo", "VIDEO"], ["https://github.com/team/repo", "GITHUB_REPOSITORY"],
    ["https://example.org/a.PDF?lang=fr", "PDF"], ["https://docs.docker.com/", "DOCUMENTATION"],
    ["https://www.coursera.org/learn/java", "COURSE"]
  ]) {
    assert.equal(run(`suggestType(${JSON.stringify(url)})`), type);
  }
  const url = run('comparableUrl("https://example.org/?utm_source=x&lesson=42#part")');
  assert.equal(url, "https://example.org/?lesson=42#part");
  assert.equal(run('findDuplicate([{ id: "a", link: "https://example.org/?fbclid=x" }], "https://example.org").id'), "a");
  const parsed = run('parseImportedUrls("https://example.org/\u005cn\u005cninvalid\u005cnhttps://example.org/?utm_source=x\u005cnhttps://youtu.be/demo")');
  assert.equal(parsed.candidates.length, 2);
  assert.equal(parsed.invalid, 1);
  assert.equal(parsed.repeated, 1);
});

test("extract relative links once, ignore anchors and non-HTTP schemes, capture metadata", () => {
  const links = [["/docs", ""], ["/docs", "Docs"], ["#part", "Ancre"], ["mailto:a@b.org", "Mail"]];
  const { run } = fixture({}, {
    location: { href: "https://example.org/" },
    window: { getSelection: () => " Extrait " },
    document: {
      title: "Tutoriels", documentElement: { lang: "fr" },
      querySelector: selector => selector.includes("og:title") ? { content: "Titre OG" } : null,
      querySelectorAll: () => links.map(([link, title]) => ({
        href: new URL(link, "https://example.org/").href,
        textContent: title, getAttribute: key => key === "href" ? link : null
      }))
    }
  });
  const page = run("extractPageData(true)");
  assert.equal(page.note, "Extrait");
  assert.equal(page.openGraphTitle, "Titre OG");
  assert.equal(JSON.stringify(page.links), JSON.stringify([{ link: "https://example.org/docs", title: "Docs" }]));
});

test("batch preserves notes on duplicate updates and records provenance on new entries", async () => {
  const { run, storage } = fixture({ "card:old": { id: "old", title: "Ancien", status: "done", note: "privé" } });
  const [existing, fresh] = await run(`resourceManager.saveBatch([
    { updateId: "old", candidate: { title: "Nouveau", type: "NOTE", note: "ignored" } },
    { candidate: { title: "Docs", link: "https://example.org/docs" } }
  ], { captureMethod: "page_links", sourcePageUrl: "https://example.org/" })`);
  assert.equal(existing.note, "privé");
  assert.equal(existing.title, "Nouveau");
  assert.equal(existing.status, "COMPLETED");
  assert.equal(fresh.sourcePageUrl, "https://example.org/");
  assert.equal(fresh.domain, "example.org");
  assert.ok(fresh.captureBatchId);
  assert.equal(Object.keys(storage).length, 2);
});

test("search and combine view, type, status, priority and favorite filters", () => {
  const { run } = fixture();
  const result = run(`filterResources([
    { title: "Z", description: "Réseau", type: "Bug", status: "INBOX", favorite: true, priority: "HIGH" },
    { title: "A", domain: "reseau.fr", type: "BUG", status: "INBOX", favorite: true, priority: "HIGH" },
    { title: "B", note: "réseau", type: "BUG", status: "COMPLETED", favorite: true, priority: "HIGH" },
    { title: "C", note: "réseau", type: "BUG", status: "INBOX", favorite: false, priority: "HIGH" }
  ], { view: "pending", query: "RESEAU", type: "BUG", status: "INBOX", priority: "HIGH", favorite: true, sort: "title" })`);
  assert.equal([...result].map(card => card.title).join(","), "A,Z");
});
