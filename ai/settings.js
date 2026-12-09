const aiSettingsKey = "ai:settings";
const aiSessionKey = "ai:groq-key";
const aiDefaults = Object.freeze({
  version: 1, enabled: false, provider: "groq", model: null,
  temperature: 0.2, maxOutputTokens: 1024, timeoutMs: 25000, responseLanguage: "fr",
  allowPageContent: false, autoAnalyze: false, maxConcurrentRequests: 2, updatedAt: null
});

function validateAISettings(input) {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).some(key => !Object.hasOwn(aiDefaults, key))) throw new AIError("INVALID_REQUEST");
  const value = { ...aiDefaults, ...input };
  if (value.provider !== "groq" || typeof value.enabled !== "boolean" ||
      typeof value.allowPageContent !== "boolean" || typeof value.autoAnalyze !== "boolean" ||
      (value.model !== null && !isGroqModel(value.model)) ||
      !Number.isFinite(value.temperature) || value.temperature < 0 || value.temperature > 1 ||
      !Number.isInteger(value.maxOutputTokens) || value.maxOutputTokens < 32 || value.maxOutputTokens > 4096 ||
      !Number.isInteger(value.timeoutMs) || value.timeoutMs < 1000 || value.timeoutMs > 25000 ||
      !Number.isInteger(value.maxConcurrentRequests) || value.maxConcurrentRequests < 1 || value.maxConcurrentRequests > 2 ||
      !["fr", "en"].includes(value.responseLanguage)) throw new AIError("INVALID_REQUEST");
  return { ...value, version: aiDefaults.version };
}

async function readAISettings() {
  const stored = (await chrome.storage.local.get(aiSettingsKey))[aiSettingsKey];
  try { return validateAISettings(stored || {}); } catch { return { ...aiDefaults }; }
}

// IndexedDB belongs to this extension's origin. Content scripts run on the
// host page's origin and cannot read this database.
const aiKeyVault = {
  async access(mode, operation) {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("a-traiter-ai-secrets", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("secrets");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new AIError("UNKNOWN_ERROR"));
      request.onblocked = () => reject(new AIError("UNKNOWN_ERROR"));
    });
    try {
      return await new Promise((resolve, reject) => {
        const transaction = db.transaction("secrets", mode);
        const request = operation(transaction.objectStore("secrets"));
        transaction.oncomplete = () => resolve(request.result);
        transaction.onabort = () => reject(new AIError("UNKNOWN_ERROR"));
        transaction.onerror = () => reject(new AIError("UNKNOWN_ERROR"));
      });
    } finally { db.close(); }
  },
  get() { return this.access("readonly", store => store.get("groq")); },
  save(key) { return this.access("readwrite", store => store.put(key, "groq")); },
  clear() { return this.access("readwrite", store => store.delete("groq")); }
};

async function readAIKey() {
  const key = (await chrome.storage.session.get(aiSessionKey))[aiSessionKey];
  if (key) return { key, remembered: false };
  const persistent = await aiKeyVault.get();
  return { key: persistent || null, remembered: Boolean(persistent) };
}

async function setAIKey(key, remember) {
  if (typeof key !== "string" || (key !== "" && !/^gsk_[a-z0-9_-]{12,240}$/i.test(key)) ||
      typeof remember !== "boolean") throw new AIError("INVALID_REQUEST");
  if (!key) key = (await readAIKey()).key;
  if (!key) throw new AIError("API_KEY_MISSING");
  if (remember) {
    await aiKeyVault.save(key);
    await chrome.storage.session.remove(aiSessionKey);
  } else {
    await chrome.storage.session.set({ [aiSessionKey]: key });
    await aiKeyVault.clear();
  }
}

async function clearAIKey() {
  await Promise.all([chrome.storage.session.remove(aiSessionKey), aiKeyVault.clear()]);
}
