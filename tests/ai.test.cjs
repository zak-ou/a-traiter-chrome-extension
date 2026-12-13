const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { webcrypto, randomUUID } = require("node:crypto");

const key = "gsk_FAKE_TEST_VALUE_123456";
const gpt = "openai/gpt-oss-20b";
const llama = "llama-3.1-8b-instant";
const dashboard = { id: "test-extension", url: "chrome-extension://test-extension/library.html", frameId: 0, documentId: "doc" };
const response = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });
const models = () => response({ data: [{ id: gpt }, { id: llama }, { id: "whisper-large-v3" }, { id: "openai/gpt-oss-120b", active: false }] });
const completion = content => response({
  choices: [{ message: { content }, finish_reason: "stop" }],
  usage: { prompt_tokens: 11, completion_tokens: 4, total_tokens: 15 }
});

function fixture(fetcher, previous = {}) {
  const local = structuredClone(previous);
  const session = {};
  let persistedKey;
  let trustedAccess;
  let granted = true;
  let sequence = 0;
  const calls = [];
  const logs = [];
  const storage = state => ({
    get: async name => name == null ? structuredClone(state) : ({ [name]: structuredClone(state[name]) }),
    set: async values => Object.assign(state, structuredClone(values)),
    remove: async names => { for (const name of [].concat(names)) delete state[name]; }
  });
  const context = vm.createContext({
    AbortController, setTimeout, clearTimeout, URL, TextEncoder, TextDecoder, crypto: { subtle: webcrypto.subtle, randomUUID },
    console: { error: (...args) => logs.push(args), log: (...args) => logs.push(args) },
    fetch: async (url, options) => {
      calls.push({ url, options });
      return fetcher(url, options, calls.length);
    },
    chrome: {
      runtime: { id: dashboard.id, getURL: path => `chrome-extension://${dashboard.id}/${path}` },
      permissions: { contains: async () => granted, remove: async () => { granted = false; } },
      storage: {
        local: storage(local),
        session: { ...storage(session), setAccessLevel: async setting => { trustedAccess = setting.accessLevel; } }
      }
    },
    vault: {
      get: async () => persistedKey,
      save: async value => { persistedKey = value; },
      clear: async () => { persistedKey = undefined; }
    }
  });
  for (const file of ["card-storage.js", "resource-manager.js", "library-store.js", "search-engine.js",
    "ai/provider.js", "ai/settings.js", "ai/prompts.js", "ai/service.js", "ai/analysis.js", "ai-agent/registry.js", "ai-assistant/stream.js"]) {
    vm.runInContext(readFileSync(join(__dirname, "..", file), "utf8"), context);
  }
  vm.runInContext("Object.assign(aiKeyVault, vault)", context);
  const run = vm.runInContext("runAIMessage", context);
  const send = (type, fields = {}, sender = dashboard) => run({ type, ...fields }, sender);
  const request = (type, fields = {}) => send(type, { requestId: `request-${++sequence}-0000`, ...fields });
  const start = async (settings = {}) => {
    await send("AI_SAVE_SETTINGS", { settings: { enabled: true, model: gpt, ...settings } });
    await send("AI_SET_API_KEY", { key, remember: false });
  };
  return { send, request, start, local, session, calls, logs, eval: code => vm.runInContext(code, context), trusted: () => trustedAccess,
    persistent: () => persistedKey, revoke: () => { granted = false; } };
}

test("BYOK secrets stay separate, persist only by choice, and can be cleared", async () => {
  const f = fixture(() => assert.fail("No network necessary"));
  const initial = await f.send("AI_GET_SETTINGS");
  assert.equal(initial.settings.enabled, false);
  assert.equal(initial.hasKey, false);
  assert.equal(f.trusted(), "TRUSTED_CONTEXTS");
  await f.start({ temperature: 0.7 });
  assert.equal(f.session["ai:groq-key"], key);
  assert.equal(f.persistent(), undefined);
  const current = await f.send("AI_GET_SETTINGS");
  assert.equal(current.settings.temperature, 0.7);
  assert.equal(current.settings.model, gpt);
  assert.equal(current.hasKey, true);
  assert.ok(!JSON.stringify({ current, local: f.local, logs: f.logs }).includes(key));
  await f.send("AI_SET_API_KEY", { key: "", remember: true });
  assert.equal(f.persistent(), key);
  assert.equal(f.session["ai:groq-key"], undefined);
  assert.equal((await f.send("AI_GET_SETTINGS")).remembered, true);
  await f.send("AI_CLEAR_API_KEY");
  assert.equal((await f.send("AI_GET_SETTINGS")).hasKey, false);
  await f.send("AI_SAVE_SETTINGS", { settings: { enabled: false } });
  await assert.rejects(f.request("AI_LIST_MODELS"), { code: "AI_DISABLED" });
});

test("reject external callers, frames, arbitrary URLs and invalid generation parameters", async () => {
  const f = fixture(() => assert.fail("No network allowed"));
  await f.start();
  await assert.rejects(f.send("AI_GET_SETTINGS", {}, { ...dashboard, url: "https://unsafe.invalid" }), { code: "PERMISSION_DENIED" });
  await assert.rejects(f.send("AI_GET_SETTINGS", {}, { ...dashboard, frameId: 2 }), { code: "PERMISSION_DENIED" });
  await assert.rejects(f.request("AI_GENERATE_TEXT", { prompt: "Bonjour", url: "https://unsafe.invalid" }), { code: "INVALID_REQUEST" });
  await assert.rejects(f.request("AI_GENERATE_TEXT", { prompt: "x".repeat(8001) }), { code: "INVALID_REQUEST" });
  await assert.rejects(f.request("AI_GENERATE_TEXT", { prompt: "Bonjour", model: [gpt] }), { code: "MODEL_UNSUPPORTED" });
  await assert.rejects(f.send("AI_SAVE_SETTINGS", { settings: { timeoutMs: 30000 } }), { code: "INVALID_REQUEST" });
  f.revoke();
  await assert.rejects(f.request("AI_LIST_MODELS"), { code: "PERMISSION_DENIED" });
  assert.equal(f.calls.length, 0);
});

test("discover documented models and verify actual generation for a connection test", async () => {
  const f = fixture(url => url.endsWith("/models") ? models() : completion("AI_CONNECTION_OK"));
  await f.start();
  const found = await f.request("AI_LIST_MODELS");
  assert.equal(found.models.length, 2);
  assert.ok(found.models.some(item => item.id === gpt && item.structured === "strict"));
  const result = await f.request("AI_TEST_CONNECTION");
  assert.equal(result.content, "AI_CONNECTION_OK");
  assert.equal(result.model, gpt);
  assert.equal(result.usage.totalTokens, 15);
  assert.ok(result.durationMs >= 0);
  const [getModels, checkModels, generate] = f.calls;
  assert.equal(getModels.url, "https://api.groq.com/openai/v1/models");
  assert.equal(checkModels.options.method, "GET");
  assert.equal(generate.url, "https://api.groq.com/openai/v1/chat/completions");
  assert.equal(generate.options.headers.Authorization, "Bearer " + key);
  assert.equal(generate.options.redirect, "error");
  assert.equal(generate.options.credentials, "omit");
  assert.equal(JSON.parse(generate.options.body).max_completion_tokens, 256);
});

test("text normalization, key redaction, JSON Schema and JSON fallback", async () => {
  const valid = { name: "Kafka", description: "Événements", category: "Streaming", tags: ["Kafka"] };
  const f = fixture((url, options) => JSON.parse(options.body).response_format
    ? completion(JSON.stringify(valid)) : completion("Résultat " + key));
  await f.start();
  const text = await f.request("AI_GENERATE_TEXT", { prompt: "Bonjour " + key });
  assert.ok(!text.content.includes(key));
  assert.ok(!f.calls[0].options.body.includes(key));
  assert.ok(!JSON.stringify(f.local).includes("Bonjour"));
  const strict = await f.request("AI_GENERATE_STRUCTURED", { prompt: "Analyse Kafka" });
  const fallback = await f.request("AI_GENERATE_STRUCTURED", { prompt: "Analyse Kafka", model: llama });
  assert.equal(strict.structuredData.name, "Kafka");
  assert.equal(fallback.structuredData.tags[0], "Kafka");
  assert.equal(JSON.parse(f.calls[1].options.body).response_format.json_schema.strict, true);
  assert.equal(JSON.parse(f.calls[2].options.body).response_format.type, "json_object");
  assert.ok(!JSON.stringify({ stored: f.local, logs: f.logs }).includes(key));
});

test("map normalized failures, bound retries and reject invalid structured responses", async () => {
  for (const [status, groqCode, expected, calls] of [
    [401, "invalid_api_key", "API_KEY_INVALID", 1], [404, "model_not_found", "MODEL_NOT_FOUND", 1],
    [429, "insufficient_quota", "QUOTA_EXCEEDED", 1], [429, "", "RATE_LIMIT_EXCEEDED", 1],
    [500, "", "PROVIDER_UNAVAILABLE", 2], [400, "", "INVALID_REQUEST", 1],
    [403, "", "PERMISSION_DENIED", 1], [503, "", "PROVIDER_UNAVAILABLE", 2]
  ]) {
    const f = fixture(() => response({ error: { code: groqCode, message: key } }, status,
      status === 429 ? { "Retry-After": "120" } : {}));
    await f.start();
    await assert.rejects(f.request("AI_GENERATE_TEXT", { prompt: "Bonsoir" }),
      error => error.code === expected && !error.message.includes(key));
    assert.equal(f.calls.length, calls);
    assert.ok(!JSON.stringify(f.local).includes(key));
  }
  const f = fixture((url, options, count) => completion(count === 1 ? "not JSON" : '{"name":"Kafka","unexpected":true}'));
  await f.start();
  await assert.rejects(f.request("AI_GENERATE_STRUCTURED", { prompt: "Analyse Kafka" }), { code: "INVALID_JSON" });
  await assert.rejects(f.request("AI_GENERATE_STRUCTURED", { prompt: "Analyse Kafka" }), { code: "SCHEMA_VALIDATION_FAILED" });
});

test("timeout, owner-scoped cancellation, usage deletion and recovery after worker restart", async () => {
  const pending = (url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
  const f = fixture(pending, { "ai:usage": [{ requestId: "stale-request", status: "PROCESSING", date: 0 }] });
  await f.start({ timeoutMs: 1000, maxConcurrentRequests: 1 });
  assert.equal((await f.send("AI_GET_USAGE")).entries[0].status, "INTERRUPTED");
  await assert.rejects(f.request("AI_GENERATE_TEXT", { prompt: "Timeout" }), { code: "REQUEST_TIMEOUT" });
  const requestId = "cancel-test-0000";
  const task = assert.rejects(f.send("AI_GENERATE_TEXT", { requestId, prompt: "Annule" }), { code: "REQUEST_CANCELLED" });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal((await f.send("AI_CANCEL_REQUEST", { requestId }, { ...dashboard, documentId: "other" })).cancelled, false);
  assert.equal((await f.send("AI_CANCEL_REQUEST", { requestId })).cancelled, true);
  await task;
  assert.ok((await f.send("AI_GET_USAGE")).entries.some(item => item.status === "CANCELLED"));
  await f.send("AI_CLEAR_USAGE");
  assert.equal((await f.send("AI_GET_USAGE")).entries.length, 0);
});

const kafka = {
  id: "kafka", title: "Kafka Documentation", originalTitle: "Kafka", description: "Guide Kafka",
  type: "DOCUMENTATION", status: "TO_READ", note: "Private note", createdAt: 1,
  link: "https://kafka.apache.org/docs?token=DO_NOT_SEND"
};

function suggestedAnalysis(basis, changes = {}) {
  return {
    suggestedTitle: "Guide Apache Kafka", description: "Documentation Kafka", shortSummary: "Kafka traite des événements.",
    summary: "Kafka explique les topics et partitions.", detailedSummary: "Les événements sont distribués par partition.",
    resourceType: "DOCUMENTATION", mainSubject: "Kafka", domain: "Systèmes distribués", language: "en",
    difficulty: "INTERMEDIATE", keyConcepts: [{ name: "Topic", description: "Regroupe les événements." }],
    technologies: ["Kafka"], tags: ["Kafka", "Event-Driven"], usefulness: "Découvrir Kafka",
    suggestedCollection: { existingCollectionId: "", proposedPath: ["Backend", "Kafka"], reason: "Documentation de streaming" },
    analysisBasis: basis, confidence: 0.8, ...changes
  };
}

test("popup-only capture prefill returns validated fields without saving a resource", async () => {
  const f = fixture((_, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.response_format.json_schema.name, "capture_draft_v2");
    const context = JSON.parse(body.messages[1].content);
    assert.ok(context.existingTags.includes("Apache Kafka"));
    return completion(JSON.stringify({
      title: "Guide Kafka", description: "Introduction à Kafka.", note: "Lire la section sur les topics.", priority: "MEDIUM", type: "TUTORIAL",
      tags: ["apache-kafka", "Introduction", "INTRODUCTION"],
      collectionId: context.collections[0].id, newCollectionName: ""
    }));
  });
  await f.start();
  const existing = await f.eval('tagManager.save({ name: "Apache Kafka" })');
  const collection = await f.eval('collectionManager.save({ name: "Kafka" })');
  const fields = { requestId: "prefill-check-001", metadata: {
    title: "Intro Kafka", description: "", domain: "example.org", language: "fr", type: "WEBSITE"
  } };
  await assert.rejects(f.send("AI_PREFILL_CAPTURE", fields), { code: "PERMISSION_DENIED" });
  const popup = { ...dashboard, url: "chrome-extension://test-extension/popup.html" };
  const result = await f.send("AI_PREFILL_CAPTURE", fields, popup);
  assert.equal(result.structuredData.title, "Guide Kafka");
  assert.equal(result.structuredData.type, "TUTORIAL");
  assert.equal(result.structuredData.note, "Lire la section sur les topics.");
  assert.equal(result.structuredData.priority, "MEDIUM");
  assert.equal(result.structuredData.tags.length, 2);
  assert.equal(result.structuredData.tags[0].id, existing.id);
  assert.equal(result.structuredData.tags[1].id, null);
  assert.equal(result.structuredData.collection.id, collection.id);
  assert.equal(Object.keys(f.local).filter(key => key.startsWith("card:")).length, 0);
  assert.equal(f.local["library:catalog"].tags.length, 1);
});

test("approved draft organization reuses tags and the collection during concurrent saves", async () => {
  const f = fixture(() => assert.fail("No network necessary"));
  const [a, b] = await f.eval(`Promise.all([
    resourceManager.create({ title: "Guide", newCollectionName: "Backend", newTagNames: ["Spring Boot"] }),
    resourceManager.create({ title: "Cours", newCollectionName: "backend", newTagNames: ["spring-boot", "REST"] })
  ])`);
  assert.equal(a.collectionId, b.collectionId);
  assert.equal(a.tagIds[0], b.tagIds[0]);
  assert.equal(f.local["library:catalog"].tags.length, 2);
  assert.equal(f.local["library:catalog"].collections.length, 1);
  assert.equal(f.local["card:" + a.id].newTagNames, undefined);
});

test("local capture tags prefer library matches and use the site and type without a provider", async () => {
  const f = fixture(() => assert.fail("No network necessary"));
  const existing = await f.eval('tagManager.save({ name: "Spring Boot" })');
  const tags = await f.eval(`(async () => suggestCaptureTags(await readLibrary(), {
    title: "Guide SPRING BOOT", description: "Tutoriel", domain: "docs.spring.io", type: "DOCUMENTATION"
  }))()`);
  assert.equal(tags[0].id, existing.id);
  assert.ok(tags.some(tag => tag.name === "spring"));
  assert.ok(tags.some(tag => tag.name === "Documentation"));
  assert.equal(f.calls.length, 0);
});

test("analysis uses one structured call, ranks local labels and never sends notes or full URLs", async () => {
  const f = fixture((_, options) => {
    const body = JSON.parse(options.body);
    const input = JSON.parse(body.messages[1].content);
    assert.equal(input.extractedContent.basis, "METADATA_ONLY");
    assert.equal(input.responseLanguage, "fr");
    assert.ok(!options.body.includes("Private note"));
    assert.ok(!options.body.includes("DO_NOT_SEND"));
    assert.equal(body.response_format.json_schema.name, "resource_analysis_v1");
    return completion(JSON.stringify(suggestedAnalysis("METADATA_ONLY", {
      suggestedCollection: { existingCollectionId: input.libraryContext.collections[0].id, proposedPath: [], reason: "Kafka" }
    })));
  }, { "card:kafka": kafka });
  await f.start();
  const collection = await f.eval('collectionManager.save({ name: "Kafka" })');
  const [tag] = await f.eval('Promise.all([tagManager.save({ name: "Kafka" }), tagManager.save({ name: "Event driven" })])');
  await f.request("AI_ANALYZE_RESOURCE", { resourceId: "kafka" });
  assert.equal(f.calls.length, 1);
  const record = await f.send("AI_GET_ANALYSIS", { resourceId: "kafka" });
  assert.equal(record.result.analysis.summary, "");
  assert.equal(record.result.analysis.difficulty, "UNKNOWN");
  assert.equal(record.result.classification.collectionId, collection.id);
  assert.ok(record.result.classification.existingTagIds.includes(tag.id));
  assert.equal(record.result.classification.newTagSuggestions.length, 0);
  assert.deepEqual(f.local["card:kafka"], kafka);
  assert.equal((await f.request("AI_ANALYZE_RESOURCE", { resourceId: "kafka" })).cached, true);
  assert.equal(f.calls.length, 1);
});

test("full, partial and empty contexts respect consent, redact inputs and support English settings", async () => {
  const content = "Kafka topics and consumers. ".repeat(24);
  const inputs = [];
  const f = fixture((_, options) => {
    const input = JSON.parse(JSON.parse(options.body).messages[1].content);
    inputs.push(input);
    return completion(JSON.stringify(suggestedAnalysis(input.extractedContent.basis)));
  }, {
    "card:kafka": { ...kafka, extractedContent: content },
    "card:video": { ...kafka, id: "video", type: "VIDEO" }
  });
  await f.start({ responseLanguage: "en", allowPageContent: true });
  await f.request("AI_ANALYZE_RESOURCE", { resourceId: "kafka" });
  assert.equal(inputs[0].extractedContent.basis, "PAGE_CONTENT");
  assert.equal(inputs[0].responseLanguage, "en");
  await f.request("AI_ANALYZE_RESOURCE", {
    resourceId: "video", excerpt: "<script>DROP_SCRIPT</script><nav>DROP_NAV</nav>Kafka\npassword: DO_NOT_SEND"
  });
  assert.equal(inputs[1].extractedContent.basis, "PARTIAL_CONTENT");
  assert.equal(inputs[1].resource.type, "VIDEO");
  assert.doesNotMatch(inputs[1].extractedContent.text, /DROP_|DO_NOT_SEND/);
  assert.equal((await f.send("AI_GET_ANALYSIS", { resourceId: "video" })).result.analysis.detailedSummary, "");
  await f.request("AI_ANALYZE_RESOURCE", { resourceId: "video", force: true, excerpt: "  " });
  assert.equal(inputs[2].extractedContent.basis, "METADATA_ONLY");
  await f.send("AI_SAVE_SETTINGS", { settings: { enabled: true, model: gpt, allowPageContent: false } });
  await assert.rejects(f.request("AI_ANALYZE_RESOURCE", { resourceId: "video", excerpt: "Interdit" }), { code: "PERMISSION_DENIED" });
  assert.equal(inputs.length, 3);
});

test("review is partial and revision-bound, preserves notes and rejected fields on reanalysis", async () => {
  let invalid = false;
  const f = fixture(() => completion(JSON.stringify(suggestedAnalysis("METADATA_ONLY", invalid ? {
    suggestedCollection: { existingCollectionId: "invented", proposedPath: [], reason: "Invalid" }
  } : {}))), { "card:kafka": kafka });
  await f.start();
  await f.request("AI_ANALYZE_RESOURCE", { resourceId: "kafka" });
  const first = (await f.send("AI_GET_ANALYSIS", { resourceId: "kafka" })).result;
  await f.send("AI_REVIEW_ANALYSIS", {
    resourceId: "kafka", revision: first.id,
    changes: { improvedTitle: "Titre approuvé", tags: ["Kafka", "kafka"], collection: ["Backend", "Kafka"] },
    rejected: ["description"]
  });
  const card = f.local["card:kafka"];
  assert.equal(card.note, kafka.note);
  assert.equal(card.title, kafka.title);
  assert.equal(card.originalTitle, kafka.originalTitle);
  assert.equal(card.status, kafka.status);
  assert.equal(card.description, kafka.description);
  assert.equal(card.improvedTitle, "Titre approuvé");
  assert.equal(card.tagIds.length, 1);
  assert.equal(f.local["library:catalog"].collections.length, 2);
  await f.eval('resourceManager.update("kafka", { description: "Modification manuelle" })');
  assert.equal((await f.send("AI_GET_ANALYSIS", { resourceId: "kafka" })).stale, true);
  invalid = true;
  await assert.rejects(f.request("AI_ANALYZE_RESOURCE", { resourceId: "kafka", force: true }), { code: "SCHEMA_VALIDATION_FAILED" });
  assert.equal((await f.send("AI_GET_ANALYSIS", { resourceId: "kafka" })).result.id, first.id);
  invalid = false;
  await f.request("AI_ANALYZE_RESOURCE", { resourceId: "kafka", force: true });
  const last = (await f.send("AI_GET_ANALYSIS", { resourceId: "kafka" })).result;
  assert.notEqual(last.id, first.id);
  assert.equal(last.decisions.description, "rejected");
  await assert.rejects(f.send("AI_REVIEW_ANALYSIS", {
    resourceId: "kafka", revision: first.id, changes: { description: "Ancienne suggestion" }, rejected: []
  }), { code: "ANALYSIS_CHANGED" });
  await assert.rejects(f.send("AI_REVIEW_ANALYSIS", {
    resourceId: "kafka", revision: last.id, changes: { note: "Écrasée" }, rejected: []
  }), { code: "INVALID_REQUEST" });
  await f.eval('resourceManager.remove("kafka")');
  assert.equal(f.local["ai:analysis:kafka"], undefined);
});

test("automatic capture analysis requires opt-in and never submits stored excerpts", async () => {
  const card = { ...kafka, link:"https://kafka.apache.org/docs", captureMethod: "page", extractedContent: "Texte confidentiel" };
  const blocked=fixture(()=>assert.fail("Signed URL cannot be used for automatic analysis"));
  assert.equal(blocked.eval('eligibleAutomaticCapture({link:"https://example.com/doc?token=redacted"})'),false);
  const f = fixture((_, options) => {
    assert.ok(!options.body.includes("Texte confidentiel"));
    return completion(JSON.stringify(suggestedAnalysis("METADATA_ONLY")));
  }, { "card:kafka": card });
  await f.start({ allowPageContent: true });
  await f.eval('queueCapturedAnalyses({ "card:kafka": { newValue: { id: "kafka", captureMethod: "page", link: "https://kafka.apache.org/" } } }); captureAnalysisQueue');
  assert.equal(f.calls.length, 0);
  await f.send("AI_SAVE_SETTINGS", { settings: { enabled: true, model: gpt, autoAnalyze: true, allowPageContent: true } });
  await f.eval('queueCapturedAnalyses({ "card:kafka": { newValue: { id: "kafka", captureMethod: "page", link: "https://docs.google.com/private" } } }); captureAnalysisQueue');
  assert.equal(f.calls.length, 0);
  await f.eval('queueCapturedAnalyses({ "card:kafka": { newValue: { id: "kafka", captureMethod: "page", link: "https://kafka.apache.org/" } } }); captureAnalysisQueue');
  assert.equal(f.calls.length, 1);
  assert.equal((await f.send("AI_GET_ANALYSIS", { resourceId: "kafka" })).run.status, "COMPLETED");
});

test("agent uses native local tool calling through the existing provider", async () => {
  const f = fixture((url, options) => {
    const body = JSON.parse(options.body);
    assert.ok(body.tools.some(tool => tool.function.name === "search_resources"));
    assert.ok(body.tools.every(tool => tool.type === "function"));
    assert.equal(body.parallel_tool_calls, false);
    return response({choices:[{finish_reason:"tool_calls",message:{tool_calls:[{
      type:"function",function:{name:"search_resources",arguments:'{"query":"AWS"}'}
    }]}}]});
  });
  await f.start();
  const result = await f.request("AI_AGENT_TURN",{prompt:"Trouve AWS"});
  assert.equal(result.decision.name,"search_resources");
  assert.equal(result.decision.args.query,"AWS");
});
test("agent JSON fallback is validated and unauthorized sender is blocked", async () => {
  const f = fixture((url,options) => {
    const body=JSON.parse(options.body);
    assert.equal(body.response_format.type,"json_object");
    assert.equal(body.tools,undefined);
    return completion('{"name":"delete_resource","args":{"id":"a"}}');
  });
  await f.start();
  f.eval('groqCapabilities["openai/gpt-oss-20b"].tools = false');
  await assert.rejects(f.request("AI_AGENT_TURN",{prompt:"Delete"}),{code:"SCHEMA_VALIDATION_FAILED"});
  await assert.rejects(f.send("AI_AGENT_TURN",{prompt:"Read",requestId:"safe-test-id-1234"},
    {...dashboard,url:"https://example.com"}),{code:"PERMISSION_DENIED"});
});

test("streamed agent reply uses the same service queue and validated decision", async () => {
  const f = fixture((url, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.stream, true);
    assert.ok(body.tools.some(tool=>tool.function.name==="retrieve_knowledge"));
    const frames = [
      {choices:[{delta:{content:'{"answer":"ok","sourceIds":[]}'},finish_reason:null}]},
      {choices:[{delta:{},finish_reason:"stop"}]}
    ];
    return new Response(frames.map(frame=>"data: "+JSON.stringify(frame)+"\n\n").join("")+"data: [DONE]\n\n");
  });
  await f.start();
  const result = await f.request("AI_AGENT_TURN",{prompt:"Bonjour",stream:true});
  assert.equal(result.decision.answer,"ok");
  assert.equal(result.decision.sourceIds.length,0);
});
