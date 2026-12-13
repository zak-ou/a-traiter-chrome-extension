const agentMemoryKey = "agent:conversations";
const agentDefaultTurns = 8;
async function agentMemory() {
  const values = (await chrome.storage.local.get(agentMemoryKey))[agentMemoryKey];
  return Array.isArray(values) ? values.map(normalizeAssistantConversation).filter(Boolean).slice(0, 20) : [];
}
function storeAgentConversation(conversation, id = conversation?.id) {
  return serializeResourceWrite(async () => {
    const items = (await agentMemory()).filter((item) => item.id !== id);
    if (conversation)
      items.unshift(normalizeAssistantConversation({ ...conversation, updatedAt: new Date().toISOString() }));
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

async function agentAI(type, fields, signal, onPreview) {
  signal.throwIfAborted();
  const requestId = crypto.randomUUID();
  const cancel = () => askAIWorker("AI_CANCEL_REQUEST", { requestId }).catch(() => {});
  const receive = (message, sender) => {
    if (
      sender.id === chrome.runtime.id &&
      message?.type === "AI_AGENT_PREVIEW" &&
      message.requestId === requestId &&
      typeof message.preview === "string" &&
      !signal.aborted
    )
      onPreview(message.preview);
  };
  if (onPreview) chrome.runtime.onMessage.addListener(receive);
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const data = await askAIWorker(type, { ...fields, requestId, ...(onPreview ? { stream: true } : {}) });
    signal.throwIfAborted();
    return data;
  } finally {
    signal.removeEventListener("abort", cancel);
    if (onPreview) chrome.runtime.onMessage.removeListener(receive);
  }
}

async function runAgent({
  message,
  conversation,
  turns = agentDefaultTurns,
  signal,
  progress = () => {},
  callAI = agentAI,
  selection = [],
  onPreview,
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
  const preferences = await assistantPreferences();
  const selected = selection.slice(0, 12);
  const publicSelection = (await readLibrary()).resources.filter(
    (r) => selected.includes(r.id) && publicKnowledgeResource(r),
  );
  const context = {
    selection: publicSelection.map((r) => r.id),
    previousResources: conversation.context?.resources || [],
    evidence: new Map(),
    detail: preferences.enabled ? preferences.detail : "standard",
    recommendations: preferences.recommendations,
    message,
    signal,
    progress,
    searches: new Map(),
    base: await agentFingerprint(await readLibrary()),
  };
  const references = new Set([...(conversation.references || []), ...context.selection]);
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
    onPreview?.("");
    progress("Réflexion · " + (turn + 1) + " / " + turns);
    const evidence = new Map([...context.evidence].slice(-5));
    const payload = {
      actualDate: new Date().toISOString().slice(0, 10),
      message: redactAISecrets(providerMessage),
      selected: publicSelection.map((r) => ({ id: r.id, title: cleanAnalysisText(r.title, 60) })),
      earlier: conversation.context,
      preferences: preferences.enabled
        ? { language: preferences.language, detail: preferences.detail, format: preferences.format }
        : undefined,
      knowledge: [...evidence.values()],
      history: conversation.messages.slice(-2).map((item) => ({ ...item, text: item.text.slice(0, 350) })),
      previousResults: (conversation.results || []).slice(-1),
      toolData: trace.slice(-3).map((item) => JSON.stringify(item).slice(0, 1000)),
      proposals: actions.map((item) => item.name),
    };
    let prompt = JSON.stringify(payload);
    for (const key of ["previousResults", "toolData", "history", "selected"]) {
      if (prompt.length <= 8000) break;
      delete payload[key];
      prompt = JSON.stringify(payload);
    }
    if (prompt.length > 8000) throw Error("Le contexte est trop volumineux. Réduis le nombre de liens.");
    const { decision } = await callAI("AI_AGENT_TURN", { prompt }, signal, onPreview);
    signal.throwIfAborted();
    if (decision.answer) {
      const citations = resolveKnowledgeCitations(decision, evidence);
      const answer =
        evidence.size && !citations.length
          ? "Aucune source n’a été confirmée pour cette réponse.\n\n" + decision.answer
          : decision.answer;
      return finish(answer, citations);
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
        if (["search_resources", "retrieve_knowledge"].includes(name) && item.data.resources?.length) {
          context.previousResources = item.data.resources.map((r) => r.id);
          context.nextContext = {
            resources: context.previousResources,
            topic: cleanAnalysisText(args.query || conversation.context?.topic, 120),
            intent: name,
          };
        }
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

  async function finish(answer, citations = []) {
    signal.throwIfAborted();
    const plan = actions.length ? await makeAgentApproval(actions, context) : null;
    if (plan) citations = [];
    if (plan)
      answer = "Les propositions sont prêtes. Consulte les paramètres et coche les actions à exécuter.";
    conversation.messages = [
      ...conversation.messages,
      agentReplyRecord("user", message),
      { ...agentReplyRecord("assistant", answer), sources: citations },
    ].slice(-30);
    if (context.nextContext) conversation.context = context.nextContext;
    conversation.references = [...references].slice(-60);
    conversation.results = display
      .filter((item) => item.success)
      .slice(-3)
      .map((item) => JSON.stringify(item).slice(0, 1200));
    conversation.pending = plan ? { id: plan.id, tools: plan.items.map((item) => item.name) } : null;
    await storeAgentConversation(conversation);
    return { answer, results: display, plan, citations };
  }
}
