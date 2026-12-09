const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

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
    get: async name => ({ [name]: structuredClone(state[name]) }),
    set: async values => Object.assign(state, structuredClone(values)),
    remove: async name => { delete state[name]; }
  });
  const context = vm.createContext({
    AbortController, setTimeout, clearTimeout, URL,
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
  for (const file of ["resource-manager.js", "ai/provider.js", "ai/settings.js", "ai/prompts.js", "ai/service.js"]) {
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
  return { send, request, start, local, session, calls, logs, trusted: () => trustedAccess,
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
