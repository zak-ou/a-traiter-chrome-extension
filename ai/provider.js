const groqOrigin = "https://api.groq.com/*";
const groqBase = "https://api.groq.com/openai/v1";

// Documented chat models. /models still controls which of these are available.
const groqCapabilities = {
  "openai/gpt-oss-20b": { structured: "strict", tools: true, reasoning: true },
  "openai/gpt-oss-120b": { structured: "strict", tools: true, reasoning: true },
  "qwen/qwen3.8-27b": { structured: "strict", tools: true },
  "meta-models/muse-spark-open": { structured: "strict", tools: true },
  "llama-3.1-8b-instant": { structured: "json", tools: true },
  "llama-3.3-70b-versatile": { structured: "json", tools: true }
};
const isGroqModel = model => typeof model === "string" && Object.hasOwn(groqCapabilities, model);

const aiErrorMessages = {
  AI_DISABLED: "Active l’IA dans les paramètres.",
  API_KEY_MISSING: "Enregistre ta clé API personnelle.",
  API_KEY_INVALID: "La clé API a été refusée par Groq.",
  PERMISSION_DENIED: "L’accès à Groq a été refusé. Vérifie la permission Chrome et les droits de ton projet.",
  MODEL_NOT_FOUND: "Ce modèle est indisponible. Actualise la liste des modèles.",
  MODEL_UNSUPPORTED: "Choisis un modèle de génération compatible.",
  RATE_LIMIT_EXCEEDED: "Limite de requêtes atteinte. Réessaie plus tard.",
  QUOTA_EXCEEDED: "Quota du projet épuisé. Vérifie tes limites dans Groq.",
  NETWORK_ERROR: "Impossible de joindre Groq. Vérifie ta connexion.",
  REQUEST_TIMEOUT: "Le délai de réponse est dépassé.",
  INVALID_RESPONSE: "Groq a renvoyé une réponse vide ou incomplète.",
  INVALID_JSON: "Le modèle a produit un JSON illisible.",
  SCHEMA_VALIDATION_FAILED: "Le JSON reçu ne correspond pas au format attendu.",
  REQUEST_CANCELLED: "Requête annulée.",
  PROVIDER_UNAVAILABLE: "Groq est momentanément indisponible.",
  INVALID_REQUEST: "Les paramètres de la requête sont invalides ou refusés par Groq.",
  QUEUE_FULL: "Trop de requêtes en attente. Réessaie dans un instant.",
  INTERRUPTED: "Le service a été interrompu. Tu peux relancer la requête.",
  ANALYSIS_CHANGED: "L’analyse a changé. Rouvre les suggestions avant de les valider.",
  UNKNOWN_ERROR: "L’opération a échoué. Réessaie."
};

class AIError extends Error {
  constructor(code, { retryable = false, retryAfterMs = 0 } = {}) {
    super(aiErrorMessages[code]);
    this.code = code;
    this.retryable = retryable;
    this.retryAfterMs = retryAfterMs;
  }
}

function publicAIError(error) {
  const code = error instanceof AIError ? error.code : "UNKNOWN_ERROR";
  return { code, message: aiErrorMessages[code] };
}

function retryDelay(value) {
  if (!value) return 0;
  const seconds = Number(value);
  return Math.max(0, Number.isFinite(seconds) ? seconds * 1000 : (Date.parse(value) - Date.now()) || 0);
}

function providerError(status, code, retryAfterMs) {
  if (status === 401) return new AIError("API_KEY_INVALID");
  if (["insufficient_quota", "quota_exceeded", "billing_hard_limit_reached"].includes(code) || status === 402) {
    return new AIError("QUOTA_EXCEEDED");
  }
  if (status === 403) return new AIError("PERMISSION_DENIED");
  if (status === 404 || ["model_not_found", "model_decommissioned"].includes(code)) return new AIError("MODEL_NOT_FOUND");
  if (code === "json_validate_failed") return new AIError("SCHEMA_VALIDATION_FAILED");
  if (status === 429) return new AIError("RATE_LIMIT_EXCEEDED", { retryable: true, retryAfterMs });
  if (status >= 500 || status === 498) return new AIError("PROVIDER_UNAVAILABLE", { retryable: true, retryAfterMs });
  if (status === 499) return new AIError("REQUEST_CANCELLED");
  return new AIError("INVALID_REQUEST");
}

function providerUsage(response) {
  const tokens = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
  return {inputTokens:tokens(response.usage?.prompt_tokens),
    outputTokens:tokens(response.usage?.completion_tokens),totalTokens:tokens(response.usage?.total_tokens)};
}

class AIProvider {
  async generate() { throw new AIError("MODEL_UNSUPPORTED"); }
  async generateStructured() { throw new AIError("MODEL_UNSUPPORTED"); }
  async listModels() { throw new AIError("MODEL_UNSUPPORTED"); }
  async testConnection(request) { return this.generate(request); }
}

class GroqProvider extends AIProvider {
  #key;
  constructor(key) {
    super();
    this.#key = key;
  }

  async #request(path, signal, body, onText) {
    let response;
    try {
      response = await fetch(groqBase + path, {
        method: body ? "POST" : "GET",
        headers: { Authorization: `Bearer ${this.#key}`, ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        credentials: "omit", redirect: "error", cache: "no-store", signal
      });
    } catch {
      if (signal.aborted) throw signal.reason;
      throw new AIError("NETWORK_ERROR", { retryable: true });
    }
    if (response.ok && onText) return readGroqCompletionStream(response.body,signal,onText);
    let payload;
    try { payload = await response.json(); } catch {
      if (signal.aborted) throw signal.reason;
      if (response.ok) throw new AIError("INVALID_RESPONSE");
    }
    if (!response.ok) throw providerError(response.status, payload?.error?.code || payload?.error?.type, retryDelay(response.headers.get("Retry-After")));
    return payload;
  }

  async listModels(signal) {
    const payload = await this.#request("/models", signal);
    if (!Array.isArray(payload?.data)) throw new AIError("INVALID_RESPONSE");
    return [...new Set(payload.data.filter(model => model?.active !== false).map(model => model?.id))]
      .filter(isGroqModel).sort()
      .map(id => ({
        id, provider: "groq", supportsText: true,
        structured: groqCapabilities[id].structured, supportsToolCalling: groqCapabilities[id].tools ?? null
      }));
  }

  async generate(request) {
    const { model, messages, options, signal } = request;
    if (!isGroqModel(model)) throw new AIError("MODEL_UNSUPPORTED");
    if (!Array.isArray(messages) || !messages.length || messages.length > 12 ||
        messages.some(message => !["system", "user", "assistant"].includes(message?.role) ||
          typeof message.content !== "string" || !message.content.trim()) ||
        messages.reduce((size, message) => size + message.content.length, 0) > 16000 ||
        !Number.isFinite(options?.temperature) || options.temperature < 0 || options.temperature > 1 ||
        !Number.isInteger(options?.maxOutputTokens) || options.maxOutputTokens < 32 || options.maxOutputTokens > 4096) {
      throw new AIError("INVALID_REQUEST");
    }
    const capabilities = groqCapabilities[model];
    const body = {
      model, messages, temperature: options.temperature, max_completion_tokens: options.maxOutputTokens
    };
    if (capabilities.reasoning) body.reasoning_effort = "low";
    if (request.tools?.length && capabilities.tools) {
      body.tools = request.tools;
      body.tool_choice = "auto";
      body.parallel_tool_calls = false;
    }
    if (request.jsonMode) body.response_format = {type:"json_object"};
    if (request.schema && capabilities.structured === "strict") {
      body.response_format = { type: "json_schema", json_schema: { name: request.schema.name, strict: true, schema: request.schema.wire } };
    } else if (request.schema && capabilities.structured === "json") {
      body.response_format = { type: "json_object" };
    }
    const onText = request.onText ? content=>request.onText(assistantStreamPreview(content,this.#key)) : null;
    const response = await this.#request("/chat/completions", signal, onText ? {...body,stream:true} : body,onText);
    const choice = response?.choices?.[0];
    const calls = choice?.message?.tool_calls;
    if (request.tools?.length && calls?.length) {
      const call = calls[0];
      if (calls.length !== 1 || call.type !== "function" || typeof call.function?.arguments !== "string" ||
          call.function.arguments.length > 5000) throw new AIError("INVALID_RESPONSE");
      let args;
      try { args = JSON.parse(redactAISecrets(call.function.arguments,this.#key)); }
      catch { throw new AIError("INVALID_JSON"); }
      return {toolCall:{name:call.function.name,args},usage:providerUsage(response)};
    }
    if (typeof choice?.message?.content !== "string" || !choice.message.content.trim() ||
        choice.message.content.length > 100000) throw new AIError("INVALID_RESPONSE");
    return {
      content: choice.message.content.replaceAll(this.#key, "[clé masquée]"),
      usage: providerUsage(response),
      finishReason: ["stop", "length", "content_filter"].includes(choice.finish_reason) ? choice.finish_reason : null
    };
  }

  generateStructured(request) { return this.generate(request); }
}

const AIProviderFactory = {
  create(provider, key) {
    if (provider === "groq") return new GroqProvider(key);
    throw new AIError("MODEL_UNSUPPORTED");
  }
};
