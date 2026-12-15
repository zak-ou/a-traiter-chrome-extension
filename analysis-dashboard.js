const analysisStatusLabels = {
  PENDING: "En attente", PROCESSING: "Analyse en cours", COMPLETED: "Analyse disponible",
  FAILED: "Analyse échouée", CANCELLED: "Analyse annulée", INTERRUPTED: "Analyse interrompue"
};
const analysisBasisLabels = {
  PAGE_CONTENT: "Contenu de page", METADATA_ONLY: "Métadonnées uniquement",
  USER_PROVIDED_CONTENT: "Contenu fourni", PARTIAL_CONTENT: "Extrait partiel"
};
let analysisBatch = null;
let analysisPanelRevision = 0;
let manualAnalysis = null;
const analysisIndicators = new Map();

chrome.storage.local.get(null).then(entries => {
  for (const [key, value] of Object.entries(entries)) {
    if (key.startsWith(analysisPrefix) && value && !analysisIndicators.has(value.resourceId)) {
      analysisIndicators.set(value.resourceId, value);
    }
  }
  if (typeof renderResources === "function") renderResources();
}).catch(() => {});

async function showResourceAnalysis(id) {
  const revision = ++analysisPanelRevision;
  const panel = byId("resource-analysis");
  panel.replaceChildren(element("h3", "Analyse IA"), element("p", "Chargement de l’analyse…"));
  try {
    const [record, configuration] = await Promise.all([
      askAIWorker("AI_GET_ANALYSIS", { resourceId: id }), askAIWorker("AI_GET_SETTINGS")
    ]);
    if (revision !== analysisPanelRevision || activeDetailsId !== id) return;
    renderResourceAnalysis(id, record, configuration);
  } catch (error) {
    if (revision === analysisPanelRevision && activeDetailsId === id) panel.replaceChildren(element("p", error.message));
  }
}

function renderResourceAnalysis(id, record, configuration) {
  const panel = byId("resource-analysis");
  const card = libraryState.resources.find(item => item.id === id);
  if (!card) return;
  const status = element("p", record.run ? analysisStatusLabels[record.run.status] : "Aucune analyse enregistrée.");
  status.setAttribute("role", "status");
  panel.replaceChildren(element("h3", "Analyse IA"), status);
  if (record.run?.code) status.append(` · ${record.run.code}`);
  if (record.stale) panel.append(element("p", "La fiche a changé depuis l’analyse. Tu peux la relancer."));
  const actions = element("div");
  actions.className = "card-actions";
  const available = configuration.settings.enabled && configuration.settings.model && configuration.hasPermission && configuration.hasKey;
  const excerpt = element("textarea");
  excerpt.maxLength = 10000;
  excerpt.rows = 3;
  if (configuration.settings.allowPageContent) panel.append(field("Extrait facultatif à transmettre à Groq", excerpt));
  const analyze = button(record.result ? "Réanalyser" : "Analyser avec l’IA", () => {
    const requestId = crypto.randomUUID();
    manualAnalysis = { id, requestId };
    analyze.disabled = true;
    cancel.disabled = false;
    status.textContent = "Analyse en cours…";
    askAIWorker("AI_ANALYZE_RESOURCE", {
      requestId, resourceId: id, ...(excerpt.value.trim() ? { excerpt: excerpt.value } : {}), force: Boolean(record.result)
    }).then(() => {
      if (activeDetailsId === id) showResourceAnalysis(id);
    }).catch(error => {
      if (activeDetailsId === id) {
        if (!status.isConnected) panel.prepend(element("p", error.message));
        else status.textContent = error.message;
      }
    }).finally(() => {
      if (manualAnalysis?.requestId === requestId) manualAnalysis = null;
      analyze.disabled = !available;
      cancel.disabled = true;
    });
  });
  const cancel = button("Annuler l’analyse", () => {
    if (manualAnalysis?.id === id) askAIWorker("AI_CANCEL_REQUEST", { requestId: manualAnalysis.requestId })
      .catch(error => { status.textContent = error.message; });
  });
  const processing = ["PENDING", "PROCESSING"].includes(record.run?.status);
  analyze.disabled = !available || processing || manualAnalysis?.id === id;
  cancel.disabled = manualAnalysis?.id !== id;
  actions.append(analyze, cancel);
  if (!available) actions.append(button("Ouvrir les réglages IA", () => navigate("settings")));
  panel.append(actions);
  if (record.result) addAnalysisReview(panel, id, record.result, card);
}

function addAnalysisReview(panel, id, result, card) {
  const { analysis, classification } = result;
  const form = element("form");
  const controls = new Map();
  const feedback = element("p");
  feedback.setAttribute("role", "status");
  let saving = false;
  async function saveReview(changes, rejected) {
    if (saving) return;
    saving = true;
    feedback.textContent = "Enregistrement…";
    try {
      await askAIWorker("AI_REVIEW_ANALYSIS", { resourceId: id, revision: result.id, changes, rejected });
      if (activeDetailsId === id) await showResourceAnalysis(id);
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      saving = false;
    }
  }
  const existingTags = classification.existingTagIds.map(id => libraryState.tags.find(tag => tag.id === id)?.name).filter(Boolean);
  const collectionPath = classification.collectionId ? pathTo(libraryState.collections, classification.collectionId).map(item => item.name) : [];
  const allTags = [...new Set([...existingTags, ...classification.newTagSuggestions])];
  const rows = [
    ["improvedTitle", "Titre amélioré", analysis.suggestedTitle], ["description", "Description", analysis.description],
    ["summary", "Résumé", analysis.summary || analysis.shortSummary], ["type", "Type", analysis.resourceType],
    ["language", "Langue", analysis.language], ["difficulty", "Niveau", analysis.difficulty],
    ["mainSubject", "Sujet principal", analysis.mainSubject], ["subjectDomain", "Domaine thématique", analysis.domain],
    ["usefulness", "Utilité", analysis.usefulness], ["collection", "Chemin de collection", (collectionPath.length ? collectionPath : analysis.suggestedCollection.proposedPath).join("\n")],
    ["tags", "Tags", allTags.join("\n")], ["keyConcepts", "Concepts clés", analysis.keyConcepts.map(item => item.name).join("\n")],
    ["technologies", "Technologies", analysis.technologies.join("\n")]
  ];
  const listFields = new Set(["collection", "tags", "keyConcepts", "technologies"]);
  form.append(element("h4", "Suggestions à valider"));
  for (const [key, label, value] of rows) {
    if (!value) continue;
    const row = element("div");
    row.className = "analysis-field";
    let input = element("textarea");
    input.rows = listFields.has(key) || key === "summary" ? 3 : 1;
    if (key === "type") input = choices(Object.entries(resourceTypes).filter(([code]) => /^[A-Z_]+$/.test(code)).map(([code, [name]]) => [code, name]));
    if (key === "difficulty") input = choices([["BEGINNER", "Débutant"], ["INTERMEDIATE", "Intermédiaire"], ["ADVANCED", "Avancé"], ["UNKNOWN", "Indéterminé"]]);
    input.value = value;
    if (key === "summary") {
      const variants = choices(Object.entries({ court: analysis.shortSummary, standard: analysis.summary, détaillé: analysis.detailedSummary })
        .filter(([, text]) => text).map(([name]) => [name, name]));
      variants.value = analysis.summary ? "standard" : "court";
      const summaries = { court: analysis.shortSummary, standard: analysis.summary, détaillé: analysis.detailedSummary };
      variants.addEventListener("change", () => { input.value = summaries[variants.value]; });
      row.append(field("Longueur du résumé", variants));
    }
    const choice = choices([["keep", "Garder la fiche telle quelle"], ["accept", "Accepter"], ["reject", "Refuser"]]);
    const previous = result.decisions?.[key];
    if (previous) row.append(element("p", previous === "accepted"
      ? key === "collection" ? "Classement appliqué." : "Déjà acceptée."
      : "Déjà refusée."));
    if (key === "type") row.append(element("p", `Type actuel · ${resourceTypes[resourceType(card.type)][0]}`));
    if (key === "collection" && analysis.suggestedCollection.reason) row.append(element("p", analysis.suggestedCollection.reason));
    if (key === "tags") {
      if (existingTags.length) row.append(element("p", `Tags existants · ${existingTags.join(", ")}`));
      if (classification.newTagSuggestions.length) row.append(element("p", `Nouveaux tags · ${classification.newTagSuggestions.join(", ")}`));
    }
    if (key === "keyConcepts") for (const item of analysis.keyConcepts) row.append(element("p", `${item.name} · ${item.description}`));
    row.append(field(listFields.has(key) ? `${label} (un par ligne)` : label, input), field(`Décision · ${label}`, choice));
    if (key === "collection") row.append(button("Appliquer ce classement", () => {
      const path = input.value.split("\n").map(name => name.trim()).filter(Boolean);
      if (!path.length) {
        feedback.textContent = "Saisis au moins un nom de collection.";
        return;
      }
      return saveReview({collection: path}, []);
    }));
    controls.set(key, { input, choice, previous });
    form.append(row);
  }
  if (analysis.analysisBasis === "METADATA_ONLY") form.append(element("p", "Contenu insuffisant pour produire un résumé."));
  const apply = element("button", "Appliquer les décisions");
  apply.type = "submit";
  form.append(button("Sélectionner les nouvelles suggestions", () => {
    for (const { choice, previous } of controls.values()) if (!previous && choice.value === "keep") choice.value = "accept";
  }), apply, feedback);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const changes = {}, rejected = [];
    for (const [key, { input, choice }] of controls) {
      if (choice.value === "reject") rejected.push(key);
      if (choice.value === "accept") changes[key] = listFields.has(key) ? input.value.split("\n").map(text => text.trim()).filter(Boolean) : input.value.trim();
    }
    if (!Object.keys(changes).length && !rejected.length) {
      feedback.textContent = "Choisis les suggestions à accepter ou à refuser.";
      return;
    }
    await saveReview(changes, rejected);
  });
  const usage = result.usage?.totalTokens;
  panel.append(element("p", [
    result.provider, result.model, displayDate(result.analyzedAt), analysisBasisLabels[analysis.analysisBasis],
    `Confiance estimée par le modèle ${Math.round(analysis.confidence * 100)} %`,
    ...(Number.isSafeInteger(usage) ? [`${usage} tokens`] : [])
  ].join(" · ")), form);
}

document.getElementById("bulk-analyze").addEventListener("click", async () => {
  if (analysisBatch) return;
  const items = visibleResources.filter(card => selectedResources.has(card.id));
  if (!items.length) return;
  const batch = { cancel: false, requestId: null };
  analysisBatch = batch;
  byId("analysis-batch").hidden = false;
  byId("analysis-batch-cancel").disabled = false;
  const list = byId("analysis-batch-list");
  const labels = items.map(card => element("li", `${card.title} · En attente`));
  list.replaceChildren(...labels);
  updateSelection();
  let completed = 0, failed = 0;
  try {
    const config = await askAIWorker("AI_GET_SETTINGS");
    if (!config.settings.enabled || !config.settings.model || !config.hasKey || !config.hasPermission) {
      throw new Error("Active et configure l’IA avant de lancer les analyses.");
    }
    for (const [index, card] of items.entries()) {
      if (batch.cancel) { labels[index].textContent = `${card.title} · Annulée`; continue; }
      batch.requestId = crypto.randomUUID();
      labels[index].textContent = `${card.title} · En cours`;
      try {
        await askAIWorker("AI_ANALYZE_RESOURCE", { resourceId: card.id, requestId: batch.requestId });
        completed++;
        labels[index].textContent = `${card.title} · Suggestions disponibles`;
        labels[index].append(" ", button("Consulter", () => openResourceDetails(card.id)));
      } catch (error) {
        if (!batch.cancel) failed++;
        labels[index].textContent = `${card.title} · ${error.message}`;
      } finally { batch.requestId = null; }
      byId("analysis-batch-status").textContent = `${index + 1} sur ${items.length} · ${completed} disponible(s) · ${failed} échec(s)`;
    }
    if (completed) byId("analysis-batch-status").append(" · Ouvre une suggestion pour appliquer son classement.");
    if (batch.cancel) byId("analysis-batch-status").append(" · Lot arrêté.");
  } catch (error) { byId("analysis-batch-status").textContent = error.message; }
  finally {
    analysisBatch = null;
    byId("analysis-batch-cancel").disabled = true;
    updateSelection();
  }
});
document.getElementById("analysis-batch-cancel").addEventListener("click", () => {
  if (!analysisBatch) return;
  analysisBatch.cancel = true;
  byId("analysis-batch-cancel").disabled = true;
  if (analysisBatch.requestId) askAIWorker("AI_CANCEL_REQUEST", { requestId: analysisBatch.requestId }).catch(console.error);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  let indicatorsChanged = false;
  for (const [key, change] of Object.entries(changes)) {
    if (!key.startsWith(analysisPrefix)) continue;
    const id = key.slice(analysisPrefix.length);
    if (change.newValue) analysisIndicators.set(id, change.newValue);
    else analysisIndicators.delete(id);
    indicatorsChanged = true;
  }
  if (indicatorsChanged && !byId("resource-browser").hidden) renderResources();
  const id = typeof activeDetailsId === "undefined" ? null : activeDetailsId;
  if (!id || !changes[analysisPrefix + id] || manualAnalysis?.id === id) return;
  const panel = byId("resource-analysis");
  const reviewing = [...panel.querySelectorAll("form select")].some(select => ["accept", "reject"].includes(select.value));
  if (!reviewing) showResourceAnalysis(id);
});
