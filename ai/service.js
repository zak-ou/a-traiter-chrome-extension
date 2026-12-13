const aiUsageKey = "ai:usage";
const aiJobs = new Map();
const aiPending = [];
let aiActive = 0;
let aiConcurrency = 2;
let aiInitialized;
let aiCooldownUntil = 0;

const aiOperations = new Set(["models", "connection", "text", "structured", "analysis", "prefill", "agent"]);
const aiRequestId = value => typeof value === "string" && /^[a-z0-9-]{12,64}$/i.test(value);

function initializeAI() {
  if (!aiInitialized) aiInitialized = serializeResourceWrite(async () => {
    await chrome.storage.session.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
    const entries = (await chrome.storage.local.get(aiUsageKey))[aiUsageKey] || [];
    const interrupted = entries.map(entry => ["PENDING", "PROCESSING"].includes(entry.status)
      ? { ...entry, status: "INTERRUPTED" } : entry);
    if (entries.some((entry, index) => entry !== interrupted[index])) {
      await chrome.storage.local.set({ [aiUsageKey]: interrupted });
    }
  }).catch(error => { aiInitialized = null; throw error; });
  return aiInitialized;
}

function writeUsage(job, changes) {
  return serializeResourceWrite(async () => {
    const entries = (await chrome.storage.local.get(aiUsageKey))[aiUsageKey] || [];
    const previous = entries.find(entry => entry.requestId === job.id);
    if (!previous && changes.status !== "PENDING") return;
    const record = {
      requestId: job.id, date: job.date, provider: "groq", operation: job.operation,
      model: job.model, ...previous, ...changes
    };
    const updated = [record, ...entries.filter(entry => entry.requestId !== job.id)]
      .sort((a, b) => b.date - a.date).slice(0, 100);
    await chrome.storage.local.set({ [aiUsageKey]: updated });
  });
}

function abortAIJob(job, code = "REQUEST_CANCELLED") {
  job.controller.abort(new AIError(code));
  const index = aiPending.indexOf(job);
  if (index >= 0) {
    aiPending.splice(index, 1);
    finishAIJob(job, "CANCELLED", {}).finally(() => job.reject(job.controller.signal.reason));
  }
}

function abortAllAIJobs() {
  for (const job of aiJobs.values()) abortAIJob(job);
}

async function finishAIJob(job, status, details) {
  if (job.resourceId && status !== "COMPLETED") {
    job.analysisError = details.code;
    try { await writeAnalysisRun(job, status); } catch { /* Preserve the original failure. */ }
  }
  try { await writeUsage(job, { status, ...details }); } catch { /* The provider result can still be used. */ }
  aiJobs.delete(job.id);
}

function waitAI(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const timer = setTimeout(() => { signal.removeEventListener("abort", cancel); resolve(); }, ms);
    function cancel() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener("abort", cancel, { once: true });
  });
}

async function retryAI(work, signal, started, timeout) {
  try { return await work(); } catch (error) {
    if (signal.aborted) throw signal.reason;
    if (!(error instanceof AIError) || !error.retryable) throw error;
    const delay = Math.max(error.retryAfterMs, 300 + Math.floor(Math.random() * 250));
    if (Date.now() - started + delay + 500 >= timeout) throw error;
    await waitAI(delay, signal);
    return work();
  }
}

async function executeAIJob(job) {
  const started = Date.now();
  const signal = job.controller.signal;
  const timeout = setTimeout(() => abortAIJob(job, "REQUEST_TIMEOUT"), job.settings.timeoutMs);
  let observedUsage;
  try {
    await writeUsage(job, { status: "PROCESSING" });
    signal.throwIfAborted();
    const settings = await readAISettings();
    if (!settings.enabled) throw new AIError("AI_DISABLED");
    if (!await chrome.permissions.contains({ origins: [groqOrigin] })) throw new AIError("PERMISSION_DENIED");
    const { key } = await readAIKey();
    if (!key) throw new AIError("API_KEY_MISSING");
    signal.throwIfAborted();
    const provider = AIProviderFactory.create(settings.provider, key);
    const attempt = work => retryAI(async () => {
      signal.throwIfAborted();
      const cooldown = aiCooldownUntil - Date.now();
      if (cooldown > 0) {
        if (Date.now() - started + cooldown + 500 >= job.settings.timeoutMs) throw new AIError("RATE_LIMIT_EXCEEDED");
        await waitAI(cooldown, signal);
      }
      try { return await work(); } catch (error) {
        if (error.code === "RATE_LIMIT_EXCEEDED") {
          aiCooldownUntil = Math.max(aiCooldownUntil, Date.now() + Math.max(error.retryAfterMs, 300));
        }
        throw error;
      }
    }, signal, started, job.settings.timeoutMs);
    let result;
    if (job.operation === "models") {
      result = { models: await attempt(() => provider.listModels(signal)) };
    } else if (job.operation === "analysis") {
      result = await executeResourceAnalysis(job, settings, provider, attempt, signal, key);
      observedUsage = result.usage;
    } else if (job.operation === "agent") {
      const native = groqCapabilities[job.model]?.tools;
      const request = {model:job.model, signal,
        messages:[
          {role:"system",content:agentSystemPrompt + (native ? "" : " Format JSON : {answer,sourceIds} ou {name,args}. Outils : " +
            Object.entries(agentTools).map(([name,tool]) => name + " " + JSON.stringify(tool.schema)).join("\n"))},
          {role:"user",content:redactAISecrets(job.prompt,key)}
        ],
        tools:native ? agentDefinitions() : undefined, jsonMode:!native,
        options:{temperature:0,maxOutputTokens:Math.max(512,settings.maxOutputTokens)}};
      let lastPreview=0;
      if(job.stream && native) request.onText=preview=>{
        if(!preview || Date.now()-lastPreview<90) return;
        lastPreview=Date.now();
        chrome.runtime.sendMessage({type:"AI_AGENT_PREVIEW",requestId:job.id,preview}).catch(()=>{});
      };
      try { result = await attempt(() => provider.generate(request)); }
      catch(error) {
        if(!request.onText || error.code!=="INVALID_REQUEST") throw error;
        delete request.onText;
        result=await attempt(()=>provider.generate(request));
      }
      observedUsage = result.usage;
      if (native && !result.toolCall && !result.content.trim().startsWith("{"))
        result.content = JSON.stringify({answer:result.content.slice(0,3000)});
      try { result = {decision:parseAgentDecision(result),usage:result.usage}; }
      catch { throw new AIError("SCHEMA_VALIDATION_FAILED"); }
    } else if (job.operation === "prefill") {
      result = await generateCaptureDraft(job, provider, attempt, signal, key);
      observedUsage = result.usage;
    } else {
      const connection = job.operation === "connection";
      const structured = job.operation === "structured";
      if (!isGroqModel(job.model)) throw new AIError("MODEL_UNSUPPORTED");
      if (connection && !(await attempt(() => provider.listModels(signal))).some(model => model.id === job.model)) {
        throw new AIError("MODEL_NOT_FOUND");
      }
      const language = job.settings.responseLanguage === "en" ? "English" : "français";
      const system = connection ? aiPrompts.connection
        : `${aiPrompts.text} Langue de réponse : ${language}.${structured ? " " + aiPrompts.structured : ""}`;
      const request = {
        requestId: job.id, model: job.model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: connection ? aiPrompts.connection : redactAISecrets(job.prompt, key) }
        ],
        options: {
          temperature: connection ? 0 : job.settings.temperature,
          maxOutputTokens: connection ? 256 : job.settings.maxOutputTokens
        },
        responseFormat: structured ? "JSON" : "TEXT", schema: structured ? playgroundSchema : null, signal
      };
      result = await attempt(() => connection ? provider.testConnection(request)
        : structured ? provider.generateStructured(request) : provider.generate(request));
      observedUsage = result.usage;
      if (connection && result.content.trim() !== "AI_CONNECTION_OK") throw new AIError("INVALID_RESPONSE");
      result.structuredData = structured ? validatePlaygroundResponse(result.content) : null;
    }
    signal.throwIfAborted();
    const durationMs = Date.now() - started;
    clearTimeout(timeout);
    await finishAIJob(job, "COMPLETED", { durationMs, usage: result.usage || null });
    job.resolve({ success: true, requestId: job.id, provider: "groq", model: job.model, durationMs, ...result });
  } catch (caught) {
    const error = signal.aborted ? signal.reason : caught;
    clearTimeout(timeout);
    await finishAIJob(job, error.code === "REQUEST_CANCELLED" ? "CANCELLED" : "FAILED", {
      durationMs: Date.now() - started, code: publicAIError(error).code, usage: observedUsage || null
    });
    job.reject(error);
  }
}

function drainAIQueue() {
  while (aiActive < aiConcurrency && aiPending.length) {
    const job = aiPending.shift();
    aiActive++;
    executeAIJob(job).finally(() => { aiActive--; drainAIQueue(); });
  }
}

async function queueAIRequest(operation, message, owner) {
  if (!aiOperations.has(operation) || !aiRequestId(message.requestId)) throw new AIError("INVALID_REQUEST");
  const requiresPrompt = operation === "text" || operation === "structured" || operation === "agent";
  if (requiresPrompt && (typeof message.prompt !== "string" || !message.prompt.trim() || message.prompt.length > 8000)) {
    throw new AIError("INVALID_REQUEST");
  }
  if (message.model !== undefined && !isGroqModel(message.model)) throw new AIError("MODEL_UNSUPPORTED");
  if (operation === "analysis") {
    if (!validAnalysisResourceId(message.resourceId) || (message.excerpt !== undefined &&
      (typeof message.excerpt !== "string" || message.excerpt.length > 10000)) ||
      (message.force !== undefined && typeof message.force !== "boolean")) throw new AIError("INVALID_REQUEST");
  }
  const settings = await readAISettings();
  const metadata = operation === "prefill" ? validateCaptureMetadata(message.metadata) : undefined;
  if (!settings.enabled) throw new AIError("AI_DISABLED");
  if (operation === "analysis" && [...aiJobs.values()].some(job => job.resourceId === message.resourceId)) {
    throw new AIError("QUEUE_FULL");
  }
  if (aiJobs.size >= 8 || aiJobs.has(message.requestId)) throw new AIError("QUEUE_FULL");
  aiConcurrency = settings.maxConcurrentRequests;
  const job = {
    id: message.requestId, date: Date.now(), operation, owner, settings,
    model: operation === "models" ? null : message.model || settings.model,
    prompt: requiresPrompt ? message.prompt : "", stream:message.stream===true, controller: new AbortController(),
    resourceId: operation === "analysis" ? message.resourceId : null, excerpt: message.excerpt,
    force: message.force, automatic: owner === "capture", metadata
  };
  aiJobs.set(job.id, job);
  try {
    await writeUsage(job, { status: "PENDING" });
    if (job.resourceId) await writeAnalysisRun(job, "PENDING");
  } catch (error) {
    aiJobs.delete(job.id);
    throw error;
  }
  if (job.controller.signal.aborted) {
    await finishAIJob(job, "CANCELLED", {});
    throw job.controller.signal.reason;
  }
  return new Promise((resolve, reject) => {
    Object.assign(job, { resolve, reject });
    aiPending.push(job);
    drainAIQueue();
  });
}

const aiMessageFields = {
  AI_GET_SETTINGS: [], AI_SAVE_SETTINGS: ["settings"],
  AI_SET_API_KEY: ["key", "remember"], AI_CLEAR_API_KEY: [], AI_RESET: [],
  AI_LIST_MODELS: ["requestId"], AI_TEST_CONNECTION: ["requestId"],
  AI_AGENT_TURN: ["requestId", "prompt", "stream"],
  AI_GENERATE_TEXT: ["requestId", "prompt", "model"], AI_GENERATE_STRUCTURED: ["requestId", "prompt", "model"],
  AI_ANALYZE_RESOURCE: ["requestId", "resourceId", "excerpt", "force"],
  AI_PREFILL_CAPTURE: ["requestId", "metadata"],
  AI_GET_ANALYSIS: ["resourceId"], AI_REVIEW_ANALYSIS: ["resourceId", "revision", "changes", "rejected"],
  AI_CANCEL_REQUEST: ["requestId"], AI_GET_USAGE: [], AI_CLEAR_USAGE: []
};

function allowAIMessage(sender, type) {
  const expected = type === "AI_PREFILL_CAPTURE" ? "popup.html" : "library.html";
  return sender?.id === chrome.runtime.id && sender.url === chrome.runtime.getURL(expected) &&
    (sender.frameId === 0 || sender.frameId === undefined);
}

async function runAIMessage(message, sender) {
  if (!allowAIMessage(sender, message.type)) throw new AIError("PERMISSION_DENIED");
  if (!Object.hasOwn(aiMessageFields, message.type) ||
      Object.keys(message).some(key => key !== "type" && !aiMessageFields[message.type].includes(key))) {
    throw new AIError("INVALID_REQUEST");
  }
  await initializeAI();
  const owner = sender.documentId || sender.tab?.id || sender.url;
  switch (message.type) {
    case "AI_GET_SETTINGS": {
      const { key, remembered } = await readAIKey();
      return { settings: await readAISettings(), hasKey: Boolean(key), remembered,
        hasPermission: await chrome.permissions.contains({ origins: [groqOrigin] }) };
    }
    case "AI_SAVE_SETTINGS": {
      const settings = validateAISettings(message.settings);
      if (settings.enabled && !await chrome.permissions.contains({ origins: [groqOrigin] })) throw new AIError("PERMISSION_DENIED");
      await serializeResourceWrite(() => chrome.storage.local.set({ [aiSettingsKey]: { ...settings, updatedAt: Date.now() } }));
      if (!settings.enabled) {
        abortAllAIJobs();
        await chrome.permissions.remove({ origins: [groqOrigin] });
      }
      return {};
    }
    case "AI_SET_API_KEY":
      abortAllAIJobs();
      await serializeResourceWrite(() => setAIKey(message.key, message.remember));
      return {};
    case "AI_CLEAR_API_KEY":
      abortAllAIJobs();
      await serializeResourceWrite(clearAIKey);
      return {};
    case "AI_RESET":
      abortAllAIJobs();
      await serializeResourceWrite(async () => {
        await clearAIKey();
        await chrome.storage.local.remove(aiSettingsKey);
      });
      await chrome.permissions.remove({ origins: [groqOrigin] });
      return {};
    case "AI_LIST_MODELS": return queueAIRequest("models", message, owner);
    case "AI_TEST_CONNECTION": return queueAIRequest("connection", message, owner);
    case "AI_AGENT_TURN":
      if(message.stream!==undefined && typeof message.stream!=="boolean") throw new AIError("INVALID_REQUEST");
      return queueAIRequest("agent", message, owner);
    case "AI_GENERATE_TEXT": return queueAIRequest("text", message, owner);
    case "AI_GENERATE_STRUCTURED": return queueAIRequest("structured", message, owner);
    case "AI_ANALYZE_RESOURCE": return queueAIRequest("analysis", message, owner);
    case "AI_PREFILL_CAPTURE": return queueAIRequest("prefill", message, owner);
    case "AI_GET_ANALYSIS":
      if (!validAnalysisResourceId(message.resourceId)) throw new AIError("INVALID_REQUEST");
      return readAnalysisState(message.resourceId);
    case "AI_REVIEW_ANALYSIS":
      if (!validAnalysisResourceId(message.resourceId) || !aiRequestId(message.revision)) throw new AIError("INVALID_REQUEST");
      await reviewAnalysis(message.resourceId, message.revision, message.changes, message.rejected);
      return {};
    case "AI_CANCEL_REQUEST": {
      if (!aiRequestId(message.requestId)) throw new AIError("INVALID_REQUEST");
      const job = aiJobs.get(message.requestId);
      if (job && job.owner === owner) abortAIJob(job);
      return { cancelled: Boolean(job && job.owner === owner) };
    }
    case "AI_GET_USAGE": return { entries: (await chrome.storage.local.get(aiUsageKey))[aiUsageKey] || [] };
    case "AI_CLEAR_USAGE":
      await serializeResourceWrite(() => chrome.storage.local.remove(aiUsageKey));
      return {};
    default: throw new AIError("INVALID_REQUEST");
  }
}
