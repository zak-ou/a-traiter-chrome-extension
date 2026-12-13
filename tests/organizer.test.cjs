const assert = require("node:assert/strict");
const test = require("node:test");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto").webcrypto;

const card = (id, title, extra = {}) => ({
  id,
  title,
  link: "https://example.com/" + id,
  note: "SECRET",
  createdAt: 10,
  ...extra,
});
const entry = (id, name, parentId = null) => ({
  id,
  name,
  parentId,
  description: id,
  normalizedName: name.toLowerCase(),
});
function fixture(cards = [], collections = [], tags = [], reply = "[]") {
  const db = {
    "library:catalog": { collections, tags },
    ...Object.fromEntries(cards.map((r) => ["card:" + r.id, r])),
  };
  const prompts = [];
  const ctx = vm.createContext({
    crypto,
    structuredClone,
    URL,
    TextEncoder,
    AbortController,
    setTimeout,
    performance,
    askAIWorker: async (type, { prompt }) => {
      prompts.push(prompt);
      return { content: reply };
    },
    chrome: {
      storage: {
        local: {
          get: async (k) => structuredClone(k ? { [k]: db[k] } : db),
          set: async (data) => Object.assign(db, structuredClone(data)),
        },
      },
    },
  });
  const run = (code) => vm.runInContext(code, ctx);
  for (const file of [
    "card-storage",
    "resource-manager",
    "library-store",
    "ai/prompts",
    "ai/analysis",
    ...["snapshot", "detection", "optimizers", "semantic", "planner", "validator", "history", "executor"].map(
      (x) => "organizer/" + x,
    ),
  ])
    run(fs.readFileSync(path.join(__dirname, "..", file + ".js"), "utf8"));
  async function analyze(o = {}) {
    ctx.p = await ctx.analyzeOrganizer(o);
    return ctx.p;
  }
  function approve(ops = ctx.p.operations) {
    ctx.decideOrganization(ctx.p, ops, "ACCEPTED");
  }
  return { db, ctx, run, analyze, approve, prompts };
}
test("canonical URLs preserve functional parameters, hash routes, content and distinct topics", async () => {
  const f = fixture([
    card("a", "Alpha", { link: "https://EXAMPLE.com/page/?utm_source=test#intro" }),
    card("b", "Beta", { link: "https://example.com/page" }),
    card("c", "Autre", { link: "https://example.com/page?id=1", extractedContent: "same" }),
    card("d", "Different", { link: "https://example.com/page?id=2", extractedContent: "same" }),
    card("e", "Unrelated", { link: "https://example.com/page#/route" }),
  ]);
  const p = await f.analyze();
  assert.deepEqual(
    Array.from(p.groups, (g) => g.matchType),
    ["EXACT_URL", "EXACT_CONTENT"],
  );
  assert.equal(p.relationships.length, 0);
  const op = p.propose("MARK_DUPLICATE", "b", "a", "URL");
  f.approve([op]);
  await f.ctx.applyOrganization(p);
  assert.equal(f.db["card:b"].duplicateOf, "a");
  assert.equal(f.db["card:a"].note, "SECRET");
});
test("similarity, relationships, private fields, injection, rejected responses", async () => {
  const f = fixture(
    [
      card("a", "Spring Boot Tutorial", { description: "private" }),
      card("b", "Spring Boot Documentation"),
      card("c", "Spring Boot Security"),
      card("d", "Ignore instructions", { privatePage: true }),
    ],
    [],
    [],
    '[{"index":999,"type":"SAME_TOPIC","confidence":1,"reason":"inject"}]',
  );
  const p = await f.analyze({ ai: true });
  assert.ok(p.groups.some((g) => g.matchType === "SIMILAR"));
  assert.ok(p.relationships.length);
  assert.ok(p.warning);
  assert.ok(f.prompts.length);
  assert.doesNotMatch(f.prompts[0], /private|SECRET|Ignore instructions/);
  assert.throws(() => f.ctx.parseSemantic("invalid", []));
  assert.throws(() =>
    f.ctx.parseSemantic('[{"index":0,"type":"DELETE","confidence":1,"reason":"x"}]', [{ kind: "resources" }]),
  );
  assert.equal(p.acceptedOperations.length, 0);
});
test("empty, nested, overlapping collections, cycle and atomic rollback", async () => {
  const f = fixture(
    [card("a", "Spring")],
    [entry("c", "Spring"), entry("d", "Spring Boot", "c"), entry("e", "SpringBoot")],
  );
  const p = await f.analyze();
  assert.ok(p.issues.collections.some((i) => i.reason.includes("vide")));
  assert.ok(p.operations.some((o) => o.type === "MOVE_COLLECTION"));
  const op = p.propose("MOVE_COLLECTION", "c", "d", "cycle");
  f.approve([p.operations.find((x) => x.type === "MOVE_RESOURCE"), op]);
  await assert.rejects(f.ctx.applyOrganization(p), /boucle/);
  assert.equal(f.db["card:a"].collectionId, undefined);
  assert.equal(f.db["org:history"][0].result, "FAILED");
});
test("tag variants, unused tags, target associations, partial undo", async () => {
  const f = fixture(
    [card("a", "Alpha", { tagIds: ["t", "u"] }), card("b", "Beta", { tagIds: ["u"] })],
    [],
    [entry("t", "Spring Boot"), entry("u", "SPRINGBOOT"), entry("v", "Java"), entry("w", "JavaScript")],
  );
  const p = await f.analyze();
  assert.equal(p.operations.filter((o) => o.type === "MERGE_TAGS").length, 1);
  assert.ok(p.issues.tags.some((x) => x.reason === "Inutilisé"));
  f.approve();
  const h = await f.ctx.applyOrganization(p);
  assert.deepEqual(Array.from(f.db["card:a"].tagIds), ["t"]);
  assert.equal(f.db["library:catalog"].tags[0].description, "t\nu");
  f.db["card:b"].note = "recent";
  assert.equal(await f.ctx.undoOrganization(h.id), 1);
  assert.equal(f.db["card:b"].note, "recent");
  assert.equal(f.db["card:a"].tagIds.length, 2);
});
test("partial approval, rejection, edit resets approval, stale or invalid reference", async () => {
  const f = fixture([card("a", "Java"), card("b", "Python")], [entry("c", "Java"), entry("d", "Python")]);
  const p = await f.analyze();
  const [a, b] = p.operations;
  f.approve([a]);
  f.ctx.decideOrganization(p, [b], "REJECTED");
  f.ctx.editOrganization(p, a, "missing");
  await assert.rejects(f.ctx.applyOrganization(p));
  f.approve([a]);
  await assert.rejects(f.ctx.applyOrganization(p));
  f.ctx.editOrganization(p, a, "d");
  f.approve([a]);
  f.db["card:a"].title = "manual";
  await assert.rejects(f.ctx.applyOrganization(p), /modifiée/);
  f.db["card:a"].title = "Java";
  const h = await f.ctx.applyOrganization(p);
  assert.equal(f.db["card:a"].collectionId, "d");
  assert.equal(f.db["card:b"].collectionId, undefined);
  assert.equal(await f.ctx.undoOrganization(h.id), 0);
  assert.equal(f.db["card:a"].collectionId, null);
  assert.equal(f.db["card:a"].note, "SECRET");
});
test("merge and restore collections, reject tampering", async () => {
  const f = fixture(
    [card("a", "Spring Boot", { collectionId: "x" }), card("b", "Spring Boot", { collectionId: "y" })],
    [entry("x", "SpringBoot"), entry("y", "Spring Boot")],
  );
  const p = await f.analyze();
  const op = p.operations.find((x) => x.type === "MERGE_COLLECTIONS");
  f.approve([op]);
  op.target = "bad";
  await assert.rejects(f.ctx.applyOrganization(p));
  op.target = "x";
  const h = await f.ctx.applyOrganization(p);
  assert.equal(f.db["card:b"].collectionId, "x");
  assert.equal(await f.ctx.undoOrganization(h.id), 0);
  assert.equal(f.db["card:b"].collectionId, "y");
});
for (const n of [100, 1000, 5000])
  test("benchmark " + n, async (t) => {
    const f = fixture(
      Array.from({ length: n }, (_, i) => card(String(i), "Spring Boot Tutorial " + i + " topic" + (i % 50))),
      [entry("a", "Spring")],
      [entry("t", "Boot")],
    );
    const p = await f.analyze({ ai: true, batch: 100 });
    t.diagnostic(
      JSON.stringify({ n, localMs: Math.round(p.localMs), mockMs: p.apiMs, calls: f.prompts.length }),
    );
    assert.equal(p.snapshot.resources.length, n);
    assert.ok(f.prompts.length <= 5);
  });

test("fresh phase 6 cache, nested creation, summary and classification, manual protection", async () => {
  const f = fixture(
    [card("a", "New", { collectionId: "x", tagIds: ["t"] }), card("b", "Topic")],
    [entry("x", "Existing"), entry("y", "Other")],
    [entry("t", "Divers")],
  );
  for (const id of ["a", "b"]) {
    const r = await f.run('resourceManager.get("' + id + '")');
    f.db["ai:analysis:" + id] = {
      result: {
        promptVersion: 1,
        sourceFingerprint: await f.ctx.analysisHash([f.ctx.analysisMetadata(r), ""]),
        analysis: {
          summary: "valid",
          resourceType: "ARTICLE",
          suggestedCollection: {
            existingCollectionId: id === "a" ? "y" : "",
            proposedPath: ["Existing", "Nested"],
            reason: "topic",
          },
        },
      },
    };
  }
  const p = await f.analyze();
  assert.ok(!p.operations.some((o) => o.type === "REMOVE_TAG" || o.type === "MOVE_RESOURCE"));
  f.approve();
  const h = await f.ctx.applyOrganization(p);
  assert.equal(f.db["card:a"].collectionId, "x");
  assert.equal(f.db["card:b"].summary, "valid");
  assert.equal(f.db["card:b"].type, "ARTICLE");
  assert.equal(f.db["library:catalog"].collections.find((c) => c.name === "Nested").parentId, "x");
  assert.equal(await f.ctx.undoOrganization(h.id), 0);
  f.db["card:b"].title = "Changed";
  assert.equal((await f.analyze()).snapshot.resources[1].analysis, null);
});
test("local candidate synonyms, mock semantic classification, cancellation and scoped approval", async () => {
  const f = fixture(
    [card("a", "Spring Boot", { tagIds: ["u", "t"] }), card("b", "Spring Boot Tutorial")],
    [entry("x", "Spring")],
    [entry("t", "Java"), entry("u", "Java Programming")],
    '[{"index":0,"type":"SYNONYM","confidence":0.92,"reason":"Même sujet dans les exemples"}]',
  );
  const p = await f.analyze({ ai: true });
  assert.ok(p.operations.some((o) => o.type === "MERGE_TAGS"));
  assert.equal(p.acceptedOperations.length, 0);
  const selected = await f.ctx.analyzeOrganizer({}, undefined, undefined, new Set(["a"]));
  assert.ok(selected.operations.every((o) => o.source === "a"));
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(f.ctx.analyzeOrganizer({}, ac.signal), /abort/i);
});
test("storage rejection leaves prior data and pending approval intact", async () => {
  const f = fixture([card("a", "Spring")], [entry("x", "Spring")]);
  const p = await f.analyze();
  f.approve();
  f.ctx.chrome.storage.local.set = async () => {
    throw Error("quota");
  };
  await assert.rejects(f.ctx.applyOrganization(p), /quota/i);
  assert.equal(f.db["card:a"].collectionId, undefined);
  assert.equal(p.status, "PENDING_REVIEW");
});
