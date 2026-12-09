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
      remove: async keys => { for (const key of [].concat(keys)) delete storage[key]; }
    } } },
    fetch() { assert.fail("Unexpected network access"); },
    ...page
  });
  for (const file of ["card-storage.js", "resource-manager.js", "library-store.js", "metadata-extractor.js", "search-engine.js", "preferences.js"]) {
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

test("collection hierarchy, ordering, rename, move, and constraint validation", async () => {
  const { run } = fixture();
  const root = await run('collectionManager.save({ name: "  Développement  " })');
  const child = await run(`collectionManager.save({ name: "Java", parentId: "${root.id}" })`);
  await assert.rejects(run(`collectionManager.save({ name: " JAVA ", parentId: "${root.id}" })`), /existe/);
  await assert.rejects(run(`collectionManager.move("${root.id}", "${child.id}")`), /boucle/);
  await assert.rejects(run(`collectionManager.move("${child.id}", "missing")`), /supprimé/);
  await run(`collectionManager.save({ name: "Backend", sortOrder: 5 }, "${root.id}")`);
  assert.equal((await run(`collectionManager.getPath("${child.id}")`)).map(item => item.name).join("/"), "Backend/Java");
  await run(`collectionManager.move("${child.id}", null)`);
  assert.equal((await run("collectionManager.getTree()"))[0].id, child.id);
});

test("collection merge resolves child conflicts explicitly and deletion moves resources without losing content", async () => {
  const { run } = fixture();
  const [source, target, nested, resource] = await run(`(async () => {
    const source = await collectionManager.save({ name: "Spring" });
    const target = await collectionManager.save({ name: "Spring Boot" });
    const nested = await collectionManager.save({ name: "Docs", parentId: source.id });
    await collectionManager.save({ name: "Docs", parentId: target.id });
    const card = await resourceManager.create({ title: "Guide", collectionId: source.id, status: "TO_READ", note: "Notes" });
    return [source, target, nested, card];
  })()`);
  await assert.rejects(run(`collectionManager.merge("${source.id}", "${target.id}")`), /existe/);
  assert.equal((await run(`resourceManager.get("${resource.id}")`)).collectionId, source.id);
  await run(`collectionManager.merge("${source.id}", "${target.id}", { "${nested.id}": "Autres docs" })`);
  await run(`collectionManager.remove("${target.id}", { resourceTarget: null, childTarget: null })`);
  const card = await run(`resourceManager.get("${resource.id}")`);
  assert.equal(card.collectionId, null);
  assert.equal(card.note, "Notes");
  assert.equal(card.status, "TO_READ");
  assert.equal((await run(`collectionManager.get("${nested.id}")`)).name, "Autres docs");
});

test("legacy tag strings migrate once, tags share stable IDs and merge or delete without losing cards", async () => {
  const { run, storage } = fixture({
    "card:old": { id: "old", title: "Java", status: "pending", tags: [" Java ", "JAVA"], note: "garder" }
  });
  await run("migrateLibraryTags()");
  await run("migrateLibraryTags()");
  const java = await run('tagManager.find("java")');
  assert.deepEqual(storage["card:old"].tagIds, [java.id]);
  await assert.rejects(run('tagManager.save({ name: "JAVA" })'), /existe/);
  const other = await run('tagManager.save({ name: " JVM " })');
  const fresh = await run(`resourceManager.create({ title: "Autre", tagIds: ["${java.id}", "${other.id}"] })`);
  await run(`tagManager.save({ name: "Java SE" }, "${java.id}")`);
  await run(`tagManager.merge("${java.id}", "${other.id}")`);
  assert.deepEqual(storage["card:" + fresh.id].tagIds, [other.id]);
  assert.equal((await run("tagManager.popular()"))[0].count, 2);
  await run(`tagManager.remove("${other.id}")`);
  assert.equal(storage["card:old"].note, "garder");
  assert.deepEqual(storage["card:" + fresh.id].tagIds, []);
});

test("batch placement, compound filters, and concurrent bulk assignments preserve fields", async () => {
  const { run, storage } = fixture();
  const [parent, child, tag, extra, one, two] = await run(`(async () => {
    const parent = await collectionManager.save({ name: "Backend" });
    const child = await collectionManager.save({ name: "Kafka", parentId: parent.id });
    const tag = await tagManager.save({ name: "Kafka" });
    const extra = await tagManager.save({ name: "Java" });
    const [one, two] = await resourceManager.saveBatch([
      { candidate: { title: "Un", note: "garder", link: "https://example.org/a", collectionId: child.id, tagIds: [tag.id] } },
      { candidate: { title: "Deux", collectionId: parent.id, tagIds: [tag.id, extra.id] } }
    ], { sourcePageUrl: "https://example.org/" });
    return [parent, child, tag, extra, one, two];
  })()`);
  const scoped = await run(`readLibrary().then(state => libraryResources(state, { collectionId: "${parent.id}", includeDescendants: true, tagIds: ["${tag.id}", "${extra.id}"], tagMode: "AND" }))`);
  assert.equal(scoped.length, 1);
  assert.equal(scoped[0].id, two.id);
  const any = await run(`readLibrary().then(state => libraryResources(state, { tagIds: ["${tag.id}", "${extra.id}"], tagMode: "OR" }))`);
  assert.equal(any.length, 2);
  await assert.rejects(run(`changeResources(["${one.id}", "missing"], { collectionId: null })`));
  assert.equal(storage["card:" + one.id].collectionId, child.id);
  await run(`Promise.all([
    changeResources(["${one.id}", "${two.id}"], { collectionId: null, status: "IN_PROGRESS" }),
    resourceManager.update("${one.id}", { favorite: true })
  ])`);
  const reopened = fixture(storage).run;
  const card = await reopened(`resourceManager.get("${one.id}")`);
  assert.equal(card.note, "garder");
  assert.equal(card.favorite, true);
  assert.equal(card.status, "IN_PROGRESS");
  assert.equal(card.collectionId, null);
  assert.equal(card.sourcePageUrl, "https://example.org/");
  assert.equal(card.createdAt, one.createdAt);
});

test("local search ranks exact matches, accepts accents and typos, and indexes organization", () => {
  const { run } = fixture();
  const ids = run(`(() => {
    const state = {
      collections: [{ id: "course", name: "Développement", parentId: null }, { id: "backend", name: "Backend", parentId: "course" }],
      tags: [{ id: "security", name: "Sécurité" }],
      resources: [
        { id: "exact", title: "Spring Boot", status: "TO_READ", createdAt: 1 },
        { id: "notes", title: "Documentation", note: "Configurer Spring Boot", collectionId: "backend", tagIds: ["security"], createdAt: 2 },
        { id: "wrong", title: "Sprint", createdAt: 3 }
      ]
    };
    const index = buildSearchIndex(state);
    const words = (query, filters = {}) => searchResources(query, { state, index, filters }).map(result => result.card.id).join(",");
    return {
      exact: words("  SPRING  boot "), typo: words("sprng boot"), partial: words("sprin boo"),
      organization: words("DEVELOPPEMENT securite"), filtered: words("spring boot", { type: "OTHER", status: "TO_READ" }),
      mismatch: words("spring boot", { collectionId: "course" }),
      descendants: words("spring boot", { collectionId: "course", includeDescendants: true, tagIds: ["security"] }),
      reset: words("spring boot")
    };
  })()`);
  assert.equal(ids.exact, "exact,notes");
  assert.equal(ids.typo, "exact,notes");
  assert.equal(ids.partial, "exact,notes");
  assert.equal(ids.organization, "notes");
  assert.equal(ids.filtered, "exact");
  assert.equal(ids.mismatch, "");
  assert.equal(ids.descendants, "notes");
  assert.equal(ids.reset, ids.exact);
});

test("statistics and recent resources use real timestamps and classify old or missing collections", () => {
  const { run } = fixture();
  const result = run(`(() => {
    const state = {
      collections: [{ id: "known", name: "Docs" }], tags: [{ id: "one", name: "Guide" }],
      resources: [
        { id: "a", type: "DOCUMENTATION", status: "COMPLETED", createdAt: 2, lastViewedAt: 3, collectionId: "known", tagIds: ["one", "one"] },
        { id: "b", type: "ARTICLE", status: "IN_PROGRESS", createdAt: 4, lastViewedAt: 1, collectionId: "removed", favorite: true },
        { id: "c", type: "ARTICLE", status: "TO_READ", createdAt: 5 }
      ]
    };
    return { stats: libraryStatistics(state), addition: recentlyAdded(state, 1)[0].id, viewed: recentlyViewed(state).map(card => card.id).join(",") };
  })()`);
  assert.equal(result.stats.total, 3);
  assert.equal(result.stats.inbox, 2);
  assert.equal(result.stats.types.ARTICLE, 2);
  assert.equal(result.stats.tags.one, 1);
  assert.equal(result.stats.status.COMPLETED, 1);
  assert.equal(result.stats.favorites, 1);
  assert.equal(result.addition, "c");
  assert.equal(result.viewed, "a,b");
});

test("preferences merge concurrently and a saved view remains dynamic after reopening", async () => {
  const { run, storage } = fixture();
  await run(`Promise.all([savePreferences({ theme: "dark" }), savePreferences({ layout: "table" })])`);
  await run(`writeSavedView({ id: "v", name: " Mes cours ", filters: { type: "COURSE" }, sort: { field: "createdAt", direction: "desc" } })`);
  await assert.rejects(run(`writeSavedView({ id: "v2", name: "mes cours" })`), /déjà/);
  await run(`resourceManager.create({ title: "Kafka", type: "COURSE" })`);
  const reopen = fixture(storage).run;
  const prefs = await reopen("readPreferences()");
  assert.equal(prefs.theme, "dark");
  assert.equal(prefs.layout, "table");
  const title = await reopen(`Promise.all([readSavedViews(), readLibrary()]).then(([[view], state]) =>
    searchResources("", { state, filters: view.filters, sort: view.sort })[0].card.title)`);
  assert.equal(title, "Kafka");
});

test("bulk restore and delete preserve other records, and only HTTP(S) links open", async () => {
  const { run, storage } = fixture({
    "card:old": { id: "old", title: "<script>alert(1)</script>", status: "ARCHIVED", previousStatus: "TO_READ", note: "privé" },
    "card:other": { id: "other", title: "Autre", status: "ARCHIVED", previousStatus: "COMPLETED" },
    "card:keep": { id: "keep", title: "À garder", status: "done" }
  });
  await run('changeResources(["old", "other"], { restore: true })');
  assert.equal(storage["card:old"].status, "TO_READ");
  assert.equal(storage["card:old"].note, "privé");
  assert.equal(storage["card:other"].status, "COMPLETED");
  assert.equal(run('isWebLink("javascript:alert(1)")'), false);
  assert.equal(run('isWebLink("data:text/html,<script>alert(1)</script>")'), false);
  await run('resourceManager.removeMany(["old", "other"])');
  assert.deepEqual(Object.keys(storage).filter(key => key.startsWith("card:")), ["card:keep"]);
});
