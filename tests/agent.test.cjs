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
    ...["registry", "tools", "approval", "agent"].map((x) => "ai-agent/" + x),
  ])
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", file + ".js"), "utf8"), ctx);
  const signal = new AbortController().signal;
  const conversation = { id: "test", messages: [], references: [] };
  const calls = [];
  const run = (message, decisions) =>
    ctx.runAgent({
      message,
      conversation,
      signal,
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
