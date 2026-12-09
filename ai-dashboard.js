const aiElement = id => document.getElementById("ai-" + id);
const aiOriginPermission = { origins: ["https://api.groq.com/*"] };
let aiDashboardSettings;
let aiModels = [];
let aiCurrentRequest = null;
let aiSettingsLoading = false;

async function askAIWorker(type, fields = {}) {
  let response;
  try { response = await chrome.runtime.sendMessage({ type, ...fields }); } catch {
    throw new Error("Le service IA a été interrompu. Réessaie.");
  }
  if (!response?.ok) throw new Error(response?.error?.message || "Le service IA est indisponible.");
  return response.data;
}

function updateAIButtons() {
  const loaded = Boolean(aiDashboardSettings);
  const busy = Boolean(aiCurrentRequest);
  const enabled = aiDashboardSettings?.settings.enabled && aiDashboardSettings.hasPermission && aiDashboardSettings.hasKey;
  aiElement("configuration").querySelector('button[type="submit"]').disabled = !loaded || aiSettingsLoading;
  for (const id of ["refresh-models", "test", "generate", "generate-json"]) aiElement(id).disabled = busy || !enabled;
  aiElement("cancel").disabled = !busy;
  aiElement("clear-key").disabled = !aiDashboardSettings?.hasKey || aiSettingsLoading;
  aiElement("reset").disabled = !loaded || aiSettingsLoading;
  aiElement("clear-result").disabled = busy;
}

function renderAIModels(savedModel) {
  const select = aiElement("model");
  const playground = aiElement("playground-model");
  const previous = playground.value || savedModel;
  const ids = Array.from(new Set([...aiModels.map(model => model.id), ...(savedModel ? [savedModel] : [])]));
  const options = () => ids.map(id => {
    const info = aiModels.find(model => model.id === id);
    return new Option(info ? `${id} · ${info.structured === "strict" ? "JSON Schema" : "JSON"}` : id, id);
  });
  select.replaceChildren(new Option("Choisir un modèle", ""), ...options());
  select.value = savedModel || "";
  playground.replaceChildren(new Option("Modèle configuré", ""), ...options());
  playground.value = ids.includes(previous) ? previous : "";
}

async function refreshAIUsage() {
  const { entries } = await askAIWorker("AI_GET_USAGE");
  if (!entries.length) {
    aiElement("usage").textContent = "Aucune requête enregistrée.";
    return;
  }
  const count = status => entries.filter(entry => entry.status === status).length;
  const tokens = entries.map(entry => entry.usage?.totalTokens).filter(Number.isSafeInteger);
  const total = tokens.reduce((sum, value) => sum + value, 0);
  const interrupted = count("INTERRUPTED"), cancelled = count("CANCELLED");
  aiElement("usage").textContent = [
    `${entries.length} requête(s)`, `${count("COMPLETED")} réussie(s)`, `${count("FAILED")} échouée(s)`,
    interrupted ? `${interrupted} interrompue(s)` : "", cancelled ? `${cancelled} annulée(s)` : "",
    tokens.length ? `${total} tokens mesurés` : "Tokens indisponibles",
    `Dernière utilisation ${new Date(entries[0].date).toLocaleString("fr")}`
  ].filter(Boolean).join(" · ");
}

async function loadAISettings() {
  aiDashboardSettings = await askAIWorker("AI_GET_SETTINGS");
  const { settings, hasKey, remembered, hasPermission } = aiDashboardSettings;
  aiElement("enabled").checked = settings.enabled;
  aiElement("provider").value = settings.provider;
  aiElement("temperature").value = settings.temperature;
  aiElement("output").value = settings.maxOutputTokens;
  aiElement("timeout").value = settings.timeoutMs / 1000;
  aiElement("language").value = settings.responseLanguage;
  aiElement("allow-content").checked = settings.allowPageContent;
  aiElement("auto-analyze").checked = settings.autoAnalyze;
  aiElement("remember").checked = remembered;
  aiElement("key").value = "";
  aiElement("key-status").textContent = hasKey ? (remembered ? "Clé conservée dans ce profil." : "Clé enregistrée pour la session.") : "Aucune clé enregistrée.";
  if (settings.enabled && !hasPermission) aiElement("status").textContent = "L’accès à Groq a été révoqué. Enregistre les réglages pour le redemander.";
  renderAIModels(settings.model);
  await refreshAIUsage();
}

function openAISettings() {
  if (aiDashboardSettings || aiSettingsLoading) return;
  aiSettingsLoading = true;
  updateAIButtons();
  aiElement("status").textContent = "Chargement des réglages IA…";
  loadAISettings().then(() => {
    if (aiElement("status").textContent === "Chargement des réglages IA…") aiElement("status").textContent = "";
  }).catch(error => { aiElement("status").textContent = error.message; })
    .finally(() => { aiSettingsLoading = false; updateAIButtons(); });
}

aiElement("configuration").addEventListener("submit", async event => {
  event.preventDefault();
  if (aiSettingsLoading || !aiDashboardSettings) return;
  const enabled = aiElement("enabled").checked;
  const key = aiElement("key").value.trim();
  const remember = aiElement("remember").checked;
  const settings = {
    ...aiDashboardSettings.settings, enabled, provider: aiElement("provider").value, model: aiElement("model").value || null,
    temperature: aiElement("temperature").valueAsNumber, maxOutputTokens: aiElement("output").valueAsNumber,
    timeoutMs: aiElement("timeout").valueAsNumber * 1000, responseLanguage: aiElement("language").value,
    allowPageContent: aiElement("allow-content").checked, autoAnalyze: aiElement("auto-analyze").checked
  };
  aiSettingsLoading = true;
  updateAIButtons();
  try {
    if (enabled && !await chrome.permissions.request(aiOriginPermission)) throw new Error("Chrome a refusé l’accès à Groq.");
    if (key || (aiDashboardSettings.hasKey && remember !== aiDashboardSettings.remembered)) {
      await askAIWorker("AI_SET_API_KEY", { key, remember });
      aiElement("key").value = "";
    }
    await askAIWorker("AI_SAVE_SETTINGS", { settings });
    if (!enabled) aiModels = [];
    await loadAISettings();
    aiElement("status").textContent = !enabled ? "IA désactivée."
      : settings.model ? "Réglages enregistrés." : "Réglages enregistrés. Actualise la liste des modèles.";
  } catch (error) { aiElement("status").textContent = error.message; }
  finally { aiSettingsLoading = false; updateAIButtons(); }
});

function aiUsageLabel(result) {
  const { usage } = result;
  return `${result.provider} · ${result.model} · ${result.durationMs} ms · ${usage?.totalTokens ?? "—"} tokens` +
    (usage?.inputTokens !== null && usage?.outputTokens !== null && usage
      ? ` (${usage.inputTokens} entrée, ${usage.outputTokens} sortie)` : "");
}

async function runDashboardAI(type, fields, target, render) {
  if (aiCurrentRequest) return;
  aiCurrentRequest = crypto.randomUUID();
  const id = aiCurrentRequest;
  target.textContent = "Requête envoyée au service IA…";
  updateAIButtons();
  try { render(await askAIWorker(type, { ...fields, requestId: id })); }
  catch (error) { target.textContent = error.message; }
  finally {
    aiCurrentRequest = null;
    updateAIButtons();
    refreshAIUsage().catch(error => { aiElement("usage").textContent = error.message; });
  }
}

aiElement("refresh-models").addEventListener("click", () => runDashboardAI("AI_LIST_MODELS", {}, aiElement("status"), result => {
  aiModels = result.models;
  renderAIModels(aiElement("model").value);
  aiElement("status").textContent = aiModels.length
    ? `${aiModels.length} modèle(s) compatible(s). Choisis un modèle et enregistre avant le test de connexion.`
    : "Aucun modèle de génération pris en charge pour ce projet.";
}));
aiElement("test").addEventListener("click", () => runDashboardAI("AI_TEST_CONNECTION", {}, aiElement("status"), result => {
  aiElement("status").textContent = `Connexion réussie · ${aiUsageLabel(result)}`;
}));
for (const [id, type] of [["generate", "AI_GENERATE_TEXT"], ["generate-json", "AI_GENERATE_STRUCTURED"]]) {
  aiElement(id).addEventListener("click", () => {
    const prompt = aiElement("prompt").value.trim();
    const model = aiElement("playground-model").value;
    if (!prompt) { aiElement("result-meta").textContent = "Saisis un prompt."; return; }
    aiElement("result").hidden = true;
    runDashboardAI(type, { prompt, ...(model ? { model } : {}) }, aiElement("result-meta"), result => {
      const output = aiElement("result");
      output.textContent = result.structuredData ? JSON.stringify(result.structuredData, null, 2) : result.content;
      output.hidden = false;
      aiElement("result-meta").textContent = aiUsageLabel(result);
    });
  });
}
aiElement("cancel").addEventListener("click", () => {
  if (!aiCurrentRequest) return;
  askAIWorker("AI_CANCEL_REQUEST", { requestId: aiCurrentRequest }).catch(error => { aiElement("status").textContent = error.message; });
});
aiElement("clear-result").addEventListener("click", () => {
  aiElement("result").replaceChildren();
  aiElement("result").hidden = true;
  aiElement("result-meta").textContent = "";
});
aiElement("clear-key").addEventListener("click", async () => {
  aiSettingsLoading = true;
  updateAIButtons();
  try {
    await askAIWorker("AI_CLEAR_API_KEY");
    await loadAISettings();
    aiElement("status").textContent = "Clé supprimée.";
  } catch (error) { aiElement("status").textContent = error.message; }
  finally { aiSettingsLoading = false; updateAIButtons(); }
});
aiElement("reset").addEventListener("click", () => openDialog("Réinitialiser les réglages IA", [
  element("p", "L’IA sera désactivée et la clé enregistrée sera supprimée.")
], async () => {
  await askAIWorker("AI_RESET");
  aiModels = [];
  await loadAISettings();
  updateAIButtons();
  aiElement("status").textContent = "Réglages IA réinitialisés.";
}, "Réinitialiser"));
aiElement("clear-usage").addEventListener("click", () => openDialog("Effacer l’historique technique", [
  element("p", "Les statistiques locales des requêtes seront supprimées.")
], async () => {
  await askAIWorker("AI_CLEAR_USAGE");
  await refreshAIUsage();
}, "Effacer l’historique"));
updateAIButtons();
