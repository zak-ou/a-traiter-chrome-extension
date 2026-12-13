const agentMemoryKey = "agent:conversations";
const agentDefaultTurns = 8;
const agentMemory = async () => (await chrome.storage.local.get(agentMemoryKey))[agentMemoryKey] || [];
function storeAgentConversation(conversation, id = conversation?.id) {
  return serializeResourceWrite(async () => {
    const items = (await agentMemory()).filter((item) => item.id !== id);
    if (conversation) items.unshift(conversation);
    await chrome.storage.local.set({ [agentMemoryKey]: items.slice(0, 20) });
  });
}

function agentReplyRecord(role, text) {
  return { role, text: cleanAnalysisText(text, role === "user" ? 600 : 1200), date: Date.now() };
}
function collectAgentReferences(result, references) {
  if (Array.isArray(result)) return result.forEach((item) => collectAgentReferences(item, references));
  if (!result || typeof result !== "object") return;
  if (typeof result.id === "string") references.add(result.id);
  for (const key of ["parentId", "collectionId"]) if (result[key]) references.add(result[key]);
  Object.values(result).forEach((item) => collectAgentReferences(item, references));
}

function checkAgentReferences(name, args, references) {
  for (const id of [
    args.id,
    args.collectionId,
    args.parentId,
    args.tagId,
    args.targetId,
    ...(args.ids || []),
  ].filter(Boolean))
    if (!references.has(id)) throw Error("Identifiant absent des résultats. Recherche d’abord l’élément.");
}

async function agentAI(type, fields, signal) {
  signal.throwIfAborted();
  const requestId = crypto.randomUUID();
  const cancel = () => askAIWorker("AI_CANCEL_REQUEST", { requestId }).catch(() => {});
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const data = await askAIWorker(type, { ...fields, requestId });
    signal.throwIfAborted();
    return data;
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}

async function runAgent({
  message,
  conversation,
  turns = agentDefaultTurns,
  signal,
  progress = () => {},
  callAI = agentAI,
}) {
  if (
    typeof message !== "string" ||
    !message.trim() ||
    message.length > 1800 ||
    !Number.isInteger(turns) ||
    turns < 1 ||
    turns > 8
  )
    throw Error("Vérifie le message ou la limite de tours.");
  const context = {
    message,
    signal,
    progress,
    searches: new Map(),
    base: await agentFingerprint(await readLibrary()),
  };
  const references = new Set(conversation.references || []);
  const urls = new Map();
  const providerMessage = message
    .split(/(\s+)/)
    .map((token) => {
      if (!isWebLink(token)) return token;
      const alias = "https://link.invalid/" + (urls.size + 1);
      urls.set(alias, token);
      return alias;
    })
    .join("");
  const trace = [],
    actions = [],
    calls = new Set();
  const display = [];
  for (let turn = 0; turn < turns; turn++) {
    signal.throwIfAborted();
    progress("Réflexion · " + (turn + 1) + " / " + turns);
    const prompt = JSON.stringify({
      actualDate: new Date().toISOString().slice(0, 10),
      message: redactAISecrets(providerMessage),
      history: conversation.messages.slice(-2).map((item) => ({ ...item, text: item.text.slice(0, 350) })),
      previousResults: (conversation.results || []).slice(-1),
      toolData: trace.slice(-3).map((item) => JSON.stringify(item).slice(0, 1000)),
      proposals: actions.map((item) => item.name),
    });
    const { decision } = await callAI("AI_AGENT_TURN", { prompt }, signal);
    signal.throwIfAborted();
    if (decision.answer) {
      return finish(decision.answer);
    }
    const { name, args } = decision;
    if (name === "create_link_resource" && urls.has(args?.url)) args.url = urls.get(args.url);
    const tool = validateAgentCall(name, args);
    const key = JSON.stringify([name, args]);
    if (calls.has(key)) return finish("L’assistant a répété un appel. Voici les résultats disponibles.");
    calls.add(key);
    const item = { id: crypto.randomUUID(), toolName: name, status: "VALIDATING" };
    const start = performance.now();
    progress("Outil · " + name);
    try {
      checkAgentReferences(name, args, references);
      if (tool.mode === "DIRECT") {
        item.data = await agentRead(name, args, context);
        collectAgentReferences(item.data, references);
        item.status = "COMPLETED";
      } else {
        const state = await readLibrary();
        checkAgentWrite(name, args, state, context);
        if (!agentSpecial(name)) agentStage(state, new Set(), name, args);
        actions.push({ name, args });
        item.status = "WAITING_APPROVAL";
      }
    } catch (error) {
      signal.throwIfAborted();
      item.status = "FAILED";
      item.error = error.message;
    }
    item.success = item.status === "COMPLETED";
    item.executionTimeMs = Math.round(performance.now() - start);
    trace.push(item);
    display.push(item);
  }
  return finish("Limite de tours atteinte. Voici les résultats disponibles.");

  async function finish(answer) {
    signal.throwIfAborted();
    const plan = actions.length ? await makeAgentApproval(actions, context) : null;
    if (plan)
      answer = "Les propositions sont prêtes. Consulte les paramètres et coche les actions à exécuter.";
    conversation.messages = [
      ...conversation.messages,
      agentReplyRecord("user", message),
      agentReplyRecord("assistant", answer),
    ].slice(-30);
    conversation.references = [...references].slice(-60);
    conversation.results = display
      .filter((item) => item.success)
      .slice(-3)
      .map((item) => JSON.stringify(item).slice(0, 1200));
    conversation.pending = plan ? { id: plan.id, tools: plan.items.map((item) => item.name) } : null;
    await storeAgentConversation(conversation);
    return { answer, results: display, plan };
  }
}
