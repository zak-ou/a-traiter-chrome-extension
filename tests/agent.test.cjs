const assert = require("node:assert/strict");
const test = require("node:test");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto").webcrypto;

function fixture() {
  const local = {
    "library:catalog": {
      collections: [{ id: "backend", name: "Backend", parentId: null }],
      tags: [{ id: "tag", name: "AWS", normalizedName: "aws" }],
    },
    "card:a": {
      id: "a",
      title: "AWS Lambda",
      link: "https://example.com/a",
      note: "SECRET_NOTE",
      createdAt: 100,
    },
  };
  const ctx = vm.createContext({
    crypto,
    structuredClone,
    URL,
    TextEncoder,
    AbortController,
    performance,
    setTimeout,
    chrome: {
      storage: {
        local: {
          get: async (k) => structuredClone(k ? { [k]: local[k] } : local),
          set: async (fields) => Object.assign(local, structuredClone(fields)),
        },
      },
    },
  });
  for (const file of [
    "card-storage",
    "resource-manager",
    "library-store",
    "search-engine",
    "ai/prompts",
    "ai/analysis",
    ...["snapshot", "detection", "optimizers", "planner", "validator", "history", "executor"].map(
      (x) => "organizer/" + x,
    ),
    "ai-assistant/conversations",
    "ai-assistant/knowledge",
    ...["registry", "tools", "approval", "agent"].map((x) => "ai-agent/" + x),
  ])
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", file + ".js"), "utf8"), ctx);
  const signal = new AbortController().signal;
  const conversation = { id: "test", messages: [], references: [] };
  const calls = [];
  const run = (message, decisions, options = {}) =>
    ctx.runAgent({
      message,
      conversation,
      signal,
      ...options,
      callAI: async (type, fields) => {
        calls.push(JSON.parse(fields.prompt));
        return { decision: structuredClone(decisions.shift()) };
      },
    });
  const approve = (p, items) =>
    ctx.approveAgentPlan(
      p,
      items.map((x) => x.id),
      [],
      null,
      signal,
    );
  return { ctx, local, run, approve, conversation, calls };
}
const call = (name, args) => ({ name, args });
const answer = { answer: "Voici le résultat." };
test("allowlist, missing arguments and prototype keys", () => {
  const { ctx } = fixture();
  assert.throws(() => ctx.validateAgentCall("delete_resource", { id: "a" }));
  assert.throws(() => ctx.validateAgentCall("constructor", {}));
  assert.throws(() => ctx.validateAgentCall("get_resource", {}));
  assert.throws(() => ctx.validateAgentCall("search_resources", JSON.parse('{"__proto__":{}}')));
  assert.throws(() => ctx.parseAgentDecision({ content: "not json" }));
  assert.equal(ctx.validateAgentCall("search_resources", {}).mode, "DIRECT");
});
test("search, contextual references, partial approval and local memory deletion", async () => {
  const f = fixture();
  await f.run("Trouve mes liens AWS", [call("search_resources", { query: "AWS" }), answer]);
  assert.ok(f.conversation.references.includes("a"));
  assert.doesNotMatch(JSON.stringify(f.calls), /SECRET_NOTE/);
  const response = await f.run("Déplace-les et crée un tag", [
    call("list_collections", { query: "Backend" }),
    call("update_resource", { id: "a", collectionId: "backend" }),
    call("create_tag", { name: "Cloud" }),
    answer,
  ]);
  assert.equal(f.local["card:a"].collectionId, undefined);
  const result = await f.approve(response.plan, [response.plan.items[0]]);
  assert.ok(result.some((r) => r.status === "REJECTED"));
  assert.equal(f.local["card:a"].collectionId, "backend");
  assert.equal(f.local["card:a"].note, "SECRET_NOTE");
  assert.ok(!f.local["library:catalog"].tags.some((t) => t.name === "Cloud"));
  await assert.rejects(f.approve(response.plan, response.plan.items), /expiré/);
  await f.ctx.storeAgentConversation(null, f.conversation.id);
  assert.equal(f.local["agent:conversations"].length, 0);
});
test("injected or invented identifiers cannot propose writes and ambiguity can return a question", async () => {
  const f = fixture();
  const result = await f.run("Où ranger ceci ?", [
    call("archive_resource", { id: "a" }),
    { answer: "Quelle fiche ?" },
  ]);
  assert.equal(result.plan, null);
  assert.match(result.results[0].error, /Identifiant/);
  assert.equal(result.answer, "Quelle fiche ?");
});
test("archive plan edited, stale, and then executed safely", async () => {
  const f = fixture();
  const result = await f.run("Renomme une collection", [
    call("list_collections", {}),
    call("rename_collection", { id: "backend", name: "DevOps" }),
    answer,
  ]);
  const [item] = result.plan.items;
  f.ctx.editAgentAction(result.plan, item, { id: "backend", name: "Platform" });
  f.local["card:a"].note = "Nouvelle note";
  await assert.rejects(f.approve(result.plan, [item]), /obsolète/);
  const archive = await f.run("Archive cette fiche", [
    call("search_resources", {}),
    call("archive_resource", { id: "a" }),
    answer,
  ]);
  await f.approve(archive.plan, archive.plan.items);
  assert.equal(f.local["card:a"].status, "ARCHIVED");
  assert.equal(f.local["card:a"].note, "Nouvelle note");
});
test("analysis, tags and organization tools only offer writes after discovery", async () => {
  const f = fixture();
  const r = await f.run("Analyse et ajoute AWS", [
    call("search_resources", {}),
    call("list_tags", {}),
    call("analyze_resource", { id: "a" }),
    call("assign_tag", { id: "a", tagId: "tag" }),
    answer,
  ]);
  assert.deepEqual(
    Array.from(r.plan.items, (x) => x.name),
    ["analyze_resource", "assign_tag"],
  );
  await f.approve(r.plan, [r.plan.items[1]]);
  assert.equal(f.local["card:a"].tagIds[0], "tag");
  const org = await f.run("Analyse la bibliothèque", [
    call("analyze_library", {}),
    call("get_organization_plan", {}),
    answer,
  ]);
  assert.equal(org.results[0].status, "COMPLETED");
});
test("links are aliased in context and cancellation interrupts a turn", async () => {
  const f = fixture();
  const result = await f.run("Enregistre https://example.com/private?token=SECRET", [
    call("create_link_resource", { url: "https://link.invalid/1" }),
    answer,
  ]);
  assert.equal(result.plan.items[0].args.url, "https://example.com/private?token=SECRET");
  assert.doesNotMatch(JSON.stringify(f.calls), /SECRET|example.com\/private/);
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(
    f.ctx.runAgent({ message: "Test", conversation: f.conversation, signal: ac.signal }),
    /abort/i,
  );
});

test("retrieves by title, tag, branch and concept without notes or private pages", async () => {
  const f = fixture();
  Object.assign(f.local["card:a"], {
    collectionId: "backend",
    tagIds: ["tag"],
    keyConcepts: ["serverless"],
    summary: "Functions triggered by events.",
    extractedContent: "Private excerpt 123",
  });
  f.local["card:b"] = {
    id: "b",
    title: "AWS Secret",
    link: "https://example.com/private",
    privatePage: true,
    note: "SECRET",
    createdAt: 100,
  };
  f.local["card:c"] = {
    id: "c",
    title: "Terraform",
    link: "https://example.com/c",
    description: "Infrastructure as code",
    collectionId: "backend",
    createdAt: 200,
  };
  for (const args of [
    { query: "Lambda" },
    { query: "AWS" },
    { query: "serverless" },
    { collectionId: "backend" },
  ]) {
    const steps = args.collectionId ? [call("list_collections", {})] : [];
    const r = await f.run("Documente la recherche", [
      ...steps,
      call("retrieve_knowledge", args),
      { answer: "Source consultée", sourceIds: ["a"] },
    ]);
    assert.equal(r.citations[0].id, "a");
    assert.equal(r.citations[0].basis, "RÉSUMÉ ENREGISTRÉ");
  }
  assert.doesNotMatch(JSON.stringify(f.calls), /SECRET_NOTE|Private excerpt 123|AWS Secret/);
  const none = await f.run("Sujet absent", [call("retrieve_knowledge", { query: "zzzzzzzz" }), answer]);
  assert.equal(none.results[0].data.total, 0);
});
test("selected links, prior order, valid sources and invented source rejection", async () => {
  const f = fixture();
  f.local["card:a"].summary = "AWS functions";
  f.local["card:c"] = {
    id: "c",
    title: "AWS EC2",
    link: "https://example.com/c",
    summary: "Virtual machines",
    createdAt: 300,
  };
  await f.run("Find AWS", [call("search_resources", { query: "AWS" }), answer]);
  const prior = [...f.conversation.context.resources];
  const comparison = await f.run("Compare les deux", [
    call("retrieve_knowledge", {}),
    {
      answer: "Fonctions ou machines virtuelles",
      sourceIds: ["a", "c"],
    },
  ]);
  assert.equal(comparison.citations.length, 2);
  assert.deepEqual(
    Array.from(comparison.results[0].data.resources, (x) => x.id),
    prior,
  );
  const selected = await f.run(
    "Résume celui-ci",
    [call("retrieve_knowledge", {}), { answer: "Fonctions", sourceIds: ["a"] }],
    { selection: ["a"] },
  );
  assert.equal(selected.results[0].data.total, 1);
  await assert.rejects(
    f.run("Cite ceci", [call("retrieve_knowledge", {}), { answer: "Fausse source", sourceIds: ["missing"] }]),
    /absente/,
  );
  assert.equal(f.local["agent:conversations"][0].messages.at(-1).sources[0].id, "a");
});
test("conversation history migrates, filters, paginates, renames and survives corrupt rows", async () => {
  const f = fixture();
  f.local["agent:conversations"] = [
    null,
    { id: "old", date: 100, messages: [{ role: "user", text: "Docker" }] },
    ...Array.from({ length: 15 }, (_, i) => ({
      id: String(i),
      messages: [{ role: "user", text: "Archive " + i }],
    })),
  ];
  const items = await f.ctx.agentMemory();
  assert.equal(items[0].title, "Docker");
  assert.equal(f.ctx.assistantHistoryPage(items, "archive", 1).items.length, 7);
  items[0].title = "Conteneurs";
  await f.ctx.storeAgentConversation(items[0]);
  assert.equal((await f.ctx.agentMemory())[0].title, "Conteneurs");
  assert.equal(f.ctx.assistantHistoryPage(await f.ctx.agentMemory(), "docker", 0).items.length, 1);
  f.local["assistant:preferences"] = {
    enabled: true,
    detail: "detailed",
    language: "en",
    recommendations: false,
  };
  assert.equal((await f.ctx.assistantPreferences()).detail, "detailed");
  assert.equal((await f.ctx.assistantPreferences()).recommendations, false);
  delete f.local["assistant:preferences"];
  assert.equal((await f.ctx.assistantPreferences()).enabled, false);
});
test("large library and long conversation keep knowledge and prompts bounded", async (t) => {
  const f = fixture();
  for (let i = 0; i < 1000; i++)
    f.local["card:bulk" + i] = {
      id: "bulk" + i,
      title: "Docker " + i,
      link: "https://example.com/" + i,
      summary: "Container ".repeat(120),
      createdAt: i,
    };
  f.conversation.messages = Array.from({ length: 28 }, () => ({ role: "user", text: "A".repeat(600) }));
  const start = performance.now();
  const result = await f.run("Synthétise Docker", [
    call("retrieve_knowledge", { query: "Docker" }),
    {
      answer: "Conteneurs",
      sourceIds: ["bulk999"],
    },
  ]);
  t.diagnostic("1 001 fiches · " + Math.round(performance.now() - start) + " ms avec modèle simulé");
  assert.equal(result.results[0].data.total, 1000);
  assert.equal(result.results[0].data.resources.length, 5);
  assert.ok(f.calls.every((p) => JSON.stringify(p).length <= 8000));
  assert.equal(f.conversation.messages.length, 30);
});
