const assert = require("node:assert/strict");
const test = require("node:test");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");

function fixture() {
  const ctx = vm.createContext({
    TextDecoder,
    AIError: Error,
    redactAISecrets: (text, key) => text.replaceAll(key, "[masqué]"),
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "ai-assistant", "stream.js"), "utf8"), ctx);
  return ctx;
}
function stream(parts) {
  return new ReadableStream({
    start(controller) {
      for (const text of parts) controller.enqueue(new TextEncoder().encode(text));
      controller.close();
    },
  });
}
const event = (delta, finish_reason = null) =>
  "data: " + JSON.stringify({ choices: [{ delta, finish_reason }] }) + "\n\n";
test("partial SSE reply and chunked native tool call are assembled", async () => {
  const ctx = fixture(),
    signal = new AbortController().signal,
    previews = [];
  const data =
    event({ content: '{"answer":"bonjour' }) +
    event({ content: ' le monde","sourceIds":[]}' }, "stop") +
    "data: [DONE]\n\n";
  const result = await ctx.readGroqCompletionStream(
    stream([data.slice(0, 35), data.slice(35)]),
    signal,
    (t) => previews.push(t),
  );
  assert.equal(previews.length, 2);
  assert.equal(JSON.parse(result.choices[0].message.content).answer, "bonjour le monde");
  const tool = await ctx.readGroqCompletionStream(
    stream([
      event({ tool_calls: [{ index: 0, function: { name: "search_resources", arguments: '{"query":' } }] }),
      event({ tool_calls: [{ index: 0, function: { arguments: '"Docker"}' } }] }, "tool_calls"),
      "data: [DONE]\n",
    ]),
    signal,
    () => assert.fail("Do not stream arguments as text"),
  );
  assert.equal(JSON.parse(tool.choices[0].message.tool_calls[0].function.arguments).query, "Docker");
});
test("interrupted or truncated streams do not produce a decision", async () => {
  const ctx = fixture();
  const ac = new AbortController();
  const data = stream([event({ content: "unverified" }), event({}, "stop"), "data: [DONE]\n"]);
  await assert.rejects(
    ctx.readGroqCompletionStream(data, ac.signal, () => ac.abort(Error("Annulé"))),
    /Annulé/,
  );
  await assert.rejects(
    ctx.readGroqCompletionStream(stream([event({}, "stop")]), new AbortController().signal, () => {}),
    /INVALID_RESPONSE/,
  );
});
