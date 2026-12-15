const dashboardFilterFields = {
  query: ["query", "Recherche", ""], kind: ["type", "Type", ""], state: ["status", "Statut", ""],
  rank: ["priority", "Priorité", ""], "only-favorites": ["favorite", "Favoris", false],
  "collection-filter": ["collection", "Collection", "*"], descendants: ["includeDescendants", "Inclure les sous-collections", true],
  "tag-mode": ["tagMode", "Correspondance des tags", "AND"], "without-tags": ["withoutTags", "Sans tags", false],
  "domain-filter": ["domain", "Domaine", ""], "language-filter": ["language", "Langue", ""],
  "difficulty-filter": ["difficulty", "Niveau", ""], "added-filter": ["added", "Ajout depuis", ""],
  "viewed-filter": ["viewed", "Consultation depuis", ""]
};
let dashboardPreferences = { ...defaultPreferences };
let savedViews = [];
let activeDetailsId = null;
let detailsOpener = null;

function dashboardFilters() {
  return {
    ...Object.fromEntries(Object.entries(dashboardFilterFields).map(([id, [key, , fallback]]) => {
      const control = byId(id);
      return [key, typeof fallback === "boolean" ? control.checked : control.value];
    })),
    tagIds: tagFilterControl.value
  };
}

function setDashboardFilters(values = {}) {
  for (const [id, [key, , fallback]] of Object.entries(dashboardFilterFields)) {
    const control = byId(id);
    if (typeof fallback === "boolean") control.checked = values[key] ?? fallback;
    else control.value = values[key] ?? fallback;
    if (control.tagName === "SELECT" && control.selectedIndex < 0) control.value = fallback;
  }
  tagFilterControl.value = (values.tagIds || []).filter(id => libraryState.tags.some(tag => tag.id === id));
}

function dashboardSort() {
  return { field: byId("sort-field").value, direction: byId("sort-direction").value };
}

function renderFilterChips(filters) {
  const chips = byId("active-filters");
  chips.replaceChildren();
  for (const [id, [key, label, fallback]] of Object.entries(dashboardFilterFields)) {
    if (filters[key] === fallback || (key === "tagMode" && !filters.tagIds.length)) continue;
    const control = byId(id);
    const text = control.selectedOptions?.[0]?.textContent || (typeof fallback === "boolean" ? "" : control.value);
    chips.append(button(`${label}${text ? ` · ${text}` : ""} ×`, () => {
      if (typeof fallback === "boolean") control.checked = fallback;
      else control.value = fallback;
      resetResultsPage();
    }));
  }
  for (const id of filters.tagIds) {
    const tag = libraryState.tags.find(entry => entry.id === id);
    if (tag) chips.append(button(`Tag · ${tag.name} ×`, () => {
      tagFilterControl.value = tagFilterControl.value.filter(value => value !== id);
      resetResultsPage();
    }));
  }
  if (chips.childElementCount) chips.append(button("Réinitialiser les filtres", () => {
    setDashboardFilters();
    resetResultsPage();
  }));
}

function renderOverview() {
  const view = byId("overview");
  const stats = dashboardStats;
  const total = element("dl");
  total.className = "overview-metrics";
  for (const [label, number] of [
    ["Ressources", stats.total], ["Non classées", stats.inbox], ["À consulter", stats.status.TO_READ || 0],
    ["En cours", stats.status.IN_PROGRESS || 0], ["Terminées", stats.status.COMPLETED || 0],
    ["Favoris", stats.favorites], ["Collections", libraryState.collections.length], ["Tags", libraryState.tags.length]
  ]) {
    const metric = element("div");
    metric.append(element("dt", label), element("dd", number));
    total.append(metric);
  }
  const overview = element("div");
  overview.className = "overview-sections";
  function section(title, items) {
    const panel = element("section");
    panel.append(element("h3", title));
    if (items.length) panel.append(...items);
    else panel.append(element("p", "Aucune donnée."));
    overview.append(panel);
  }
  function topItems(items, counts, mode) {
    return [...items].filter(item => counts[item.id]).sort((a, b) => counts[b.id] - counts[a.id]).slice(0, 5)
      .map(item => button(`${item.name} · ${counts[item.id]}`, () => navigate(mode, item.id)));
  }
  section("Derniers ajouts", recentlyAdded(libraryState).map(card => button(card.title, event => openResourceDetails(card.id, event.currentTarget))));
  section("Dernières consultations", recentlyViewed(libraryState).map(card => button(card.title, event => openResourceDetails(card.id, event.currentTarget))));
  section("Collections les plus utilisées", topItems(libraryState.collections, stats.collections, "collection"));
  section("Tags les plus utilisés", topItems(libraryState.tags, stats.tags, "tag"));
  section("Répartition par type", Object.entries(stats.types).sort((a, b) => b[1] - a[1])
    .map(([type, count]) => element("p", `${resourceTypes[type][0]} · ${count}`)));
  section("Répartition par statut", Object.entries(stats.status)
    .map(([status, count]) => element("p", `${resourceStatuses[status] || status} · ${count}`)));
  const progress = element("progress");
  progress.max = stats.total || 1;
  progress.value = stats.status.COMPLETED || 0;
  const progressLabel = field(`Progression · ${progress.value} sur ${stats.total} terminées`, progress);
  view.replaceChildren(total, progressLabel, overview);
}

function resourceLink(card, label = "Ouvrir la ressource") {
  if (!isWebLink(card.link)) return null;
  const link = element("a", label);
  link.href = card.link;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.addEventListener("click", () => resourceManager.recordAccess(card.id).catch(console.error));
  link.addEventListener("auxclick", event => {
    if (event.button === 1) resourceManager.recordAccess(card.id).catch(console.error);
  });
  return link;
}

const displayDate = value => value ? new Date(value).toLocaleString("fr", { dateStyle: "medium", timeStyle: "short" }) : "";

function openResourceDetails(id, opener, record = true) {
  const card = libraryState.resources.find(item => item.id === id);
  if (!card) return;
  activeDetailsId = id;
  if (opener) detailsOpener = opener;
  const panel = byId("resource-details");
  panel.hidden = false;
  byId("resource-heading").textContent = card.title;
  const actions = element("div");
  actions.className = "card-actions";
  const link = resourceLink(card);
  if (link) actions.append(link, button("Copier le lien", () => runDashboardAction(async () => {
    await navigator.clipboard.writeText(card.link);
    byId("library-message").textContent = "Lien copié.";
  })));
  actions.append(button("Modifier", () => editResource(card)), button("Déplacer", () => editResourcePlacement(card)),
    button(card.favorite ? "Retirer des favoris" : "Ajouter aux favoris",
      () => runDashboardAction(() => resourceManager.update(id, { favorite: !card.favorite }))),
    button(card.status === "ARCHIVED" ? "Restaurer" : "Archiver",
      () => runDashboardAction(() => card.status === "ARCHIVED" ? resourceManager.restore(card) : resourceManager.archive(card))),
    button("Supprimer", () => confirmResourceDelete([id])));
  const values = element("dl");
  const path = pathTo(libraryState.collections, card.collectionId).map(item => item.name).join(" › ");
  for (const [label, value] of [
    ["Titre original", card.originalTitle], ["Titre amélioré", card.improvedTitle], ["URL", card.link], ["Domaine", card.domain],
    ["Description", card.description], ["Résumé", card.summary], ["Type", resourceTypes[resourceType(card.type)][0]],
    ["Collection", path || viewLabels.inbox], ["Tags", libraryState.tags.filter(tag => card.tagIds?.includes(tag.id)).map(tag => tag.name).join(", ")],
    ["Notes personnelles", card.note], ["Langue", card.language], ["Niveau", card.difficulty],
    ["Statut", resourceStatuses[card.status]], ["Priorité", resourcePriorities[card.priority]],
    ["Création", displayDate(card.createdAt)], ["Modification", displayDate(card.updatedAt)],
    ["Dernière consultation", displayDate(card.lastViewedAt)],
    ["Provenance", [card.sourcePageTitle, card.sourcePageUrl, {
      selection: "Sélection de texte", page: "Page active", page_links: "Liens d’une page",
      tabs: "Onglets ouverts", import: "Import d’URL", manual: "Saisie manuelle"
    }[card.captureMethod]].filter(Boolean).join(" · ")],
    ["Concepts clés", card.keyConcepts?.join(", ")]
  ]) if (value) values.append(element("dt", label), element("dd", value));
  if (record) {
    byId("resource-details-content").replaceChildren(actions, values);
    showResourceAnalysis(id);
    byId("close-resource").focus();
    byId("close-resource").scrollIntoView({ block: "nearest" });
    resourceManager.recordAccess(id).catch(console.error);
  } else {
    const content = byId("resource-details-content");
    const actionIndex = [...content.querySelectorAll(".card-actions > *")].indexOf(document.activeElement);
    content.replaceChildren(actions, values);
    if (actionIndex >= 0) actions.children[actionIndex]?.focus();
  }
}

function closeResourceDetails(restoreFocus = true) {
  activeDetailsId = null;
  byId("resource-analysis").replaceChildren();
  byId("resource-details").hidden = true;
  if (restoreFocus) (detailsOpener?.isConnected ? detailsOpener : byId("query")).focus();
  detailsOpener = null;
}

function confirmResourceDelete(ids) {
  openDialog("Supprimer les ressources", [
    element("p", `${ids.length} ressource(s) seront supprimées définitivement.`)
  ], async () => {
    await resourceManager.removeMany(ids);
    if (ids.includes(activeDetailsId)) closeResourceDetails();
    for (const id of ids) selectedResources.delete(id);
  }, "Supprimer définitivement");
}

function editResource(card) {
  const title = element("input");
  title.required = true;
  const link = element("input");
  link.type = "url";
  const type = choices(Object.entries(resourceTypes).map(([id, [label]]) => [id, label]));
  const status = choices(Object.entries(resourceStatuses));
  const priority = choices(Object.entries(resourcePriorities), "Sans priorité");
  const controls = {
    title, link, type, status, priority, originalTitle: element("input"), note: element("textarea"),
    description: element("textarea"), summary: element("textarea"), language: element("input"), difficulty: element("input")
  };
  const labels = {
    title: "Titre", link: "URL", type: "Type", status: "Statut", priority: "Priorité",
    originalTitle: "Titre original", note: "Notes personnelles", description: "Description",
    summary: "Résumé", language: "Langue", difficulty: "Niveau"
  };
  const baseline = { ...card, type: resourceType(card?.type || dashboardPreferences.captureType), status: card?.status || dashboardPreferences.captureStatus };
  for (const [key, control] of Object.entries(controls)) control.value = baseline[key] || "";
  const initialFields = Object.fromEntries(Object.entries(controls).map(([key, control]) => [key, control.value.trim()]));
  const placementHost = element("div");
  const placement = placementControls(placementHost);
  placement.refresh(libraryState);
  placement.value = card || { collectionId: dashboardPreferences.captureCollection };
  openDialog(card ? "Modifier la ressource" : "Ajouter une ressource", [
    ...Object.entries(controls).map(([key, control]) => field(labels[key], control)), placementHost
  ], async () => {
    const fields = Object.fromEntries(Object.entries(controls).map(([key, control]) => [key, control.value.trim()]));
    if (!fields.title) throw new Error("Saisis un titre.");
    if (fields.link && !isWebLink(fields.link)) throw new Error("Saisis une URL HTTP ou HTTPS.");
    const duplicate = fields.link !== card?.link && findDuplicate(libraryState.resources, fields.link, card?.id);
    if (duplicate && !document.querySelector("#confirm-dashboard-duplicate")?.checked) {
      if (!byId("confirm-dashboard-duplicate")) {
        const check = element("input");
        check.type = "checkbox";
        check.id = "confirm-dashboard-duplicate";
        byId("dialog-fields").append(field(" Confirmer l’enregistrement séparé", check));
      }
      throw new Error(`URL déjà enregistrée dans « ${duplicate.title} ».`);
    }
    const values = { ...fields, ...placement.value };
    if (!card) return resourceManager.create(values);
    const changes = Object.fromEntries(Object.entries(values).filter(([key, value]) =>
      Array.isArray(value) ? JSON.stringify(value) !== JSON.stringify(card[key] || []) :
        (key === "collectionId" ? card.collectionId || "" : initialFields[key]) !== (value || "")));
    if (Object.hasOwn(changes, "link")) Object.assign(changes, { favicon: "", extractedContent: "", extractedContentPartial: false });
    if (Object.hasOwn(changes, "status")) changes.previousStatus = changes.status === "ARCHIVED" ? card.status : null;
    return resourceManager.update(card.id, changes);
  });
}

async function runDashboardAction(action) {
  try { await action(); } catch (error) { byId("library-message").textContent = error.message; }
}

function renderSettings() {
  const view = byId("settings");
  const prefs = dashboardPreferences;
  const selector = (label, key, entries) => {
    const select = choices(entries);
    select.value = prefs[key];
    select.addEventListener("change", () => runDashboardAction(() => savePreferences({ [key]: select.value })));
    return field(label, select);
  };
  const collection = element("select");
  collectionOptions(collection, libraryState.collections);
  collection.value = prefs.captureCollection || "";
  collection.addEventListener("change", () => runDashboardAction(() => savePreferences({ captureCollection: collection.value || null })));
  const storage = element("p");
  storage.textContent = `${libraryState.resources.length} ressources · ${libraryState.collections.length} collections · ${libraryState.tags.length} tags`;
  chrome.storage.local.getBytesInUse?.(null).then(bytes => {
    const quota=chrome.storage.local.QUOTA_BYTES;
    storage.append(` · ${new Intl.NumberFormat("fr", { maximumFractionDigits: 1 }).format(bytes / 1024)} Kio`);
    if(quota && bytes>=quota*0.85) storage.append(" · Espace bientôt plein. Exporte une sauvegarde.");
  }).catch(console.error);
  const aiSettingsLink = element("a", "Accéder aux réglages IA");
  aiSettingsLink.href = "#ai-settings";
  aiSettingsLink.addEventListener("click", event => {
    event.preventDefault();
    byId("ai-settings").scrollIntoView({ block: "start" });
    byId("ai-enabled").focus({ preventScroll: true });
  });
  view.replaceChildren(aiSettingsLink, element("h3", "Général"), element("p", "Langue disponible · Français"),
    selector("Page d’accueil", "home", Object.entries(viewLabels).filter(([key]) => key !== "settings")),
    selector("Affichage par défaut", "layout", [["list", "Liste"], ["grid", "Grille"], ["table", "Tableau"]]),
    element("h3", "Apparence"),
    selector("Thème", "theme", [["system", "Système"], ["light", "Clair"], ["dark", "Sombre"]]),
    selector("Densité", "density", [["comfortable", "Confortable"], ["compact", "Compacte"]]),
    element("h3", "Capture"),
    selector("Type par défaut", "captureType", [["", "Automatique"], ...Object.entries(resourceTypes).map(([id, [label]]) => [id, label])]),
    selector("Statut par défaut", "captureStatus", Object.entries(resourceStatuses)),
    field("Collection par défaut", collection), element("h3", "Stockage local"), storage,
    element("p","L’export contient les notes et les liens. Garde le fichier dans un emplacement privé."),
    button("Exporter la bibliothèque (JSON)",()=>runDashboardAction(downloadLibraryBackup)),
    button("Importer une sauvegarde",openBackupImport),
    button("Nettoyer les analyses orphelines",()=>runDashboardAction(async()=>{
      const count=await removeOrphanedAnalysisCache();
      byId("library-message").textContent=count+" analyses sans fiche supprimées du cache.";
    })));
}

function renderSavedViews() {
  byId("saved-views").replaceChildren(...savedViews.map(view => {
    const row = element("div");
    const open = button(view.name, () => {
      navigate(view.mode, view.scopeId, false);
      setDashboardFilters(view.filters);
      byId("sort-field").value = view.sort.field;
      byId("sort-direction").value = view.sort.direction;
      resetResultsPage();
    });
    row.append(open, menu(view.name, button("Renommer", () => editSavedView(view)),
      button("Enregistrer les filtres actuels", () => runDashboardAction(() => writeSavedView(snapshotView(view.name, view.id)))),
      button("Supprimer", () => openDialog(`Supprimer « ${view.name} »`, [element("p", "Les ressources restent dans la bibliothèque.")], () => writeSavedView(view, true), "Supprimer"))));
    return row;
  }));
}

function snapshotView(name, id = crypto.randomUUID()) {
  const scope = ["overview", "settings", "tags"].includes(libraryView.mode) ? { mode: "all" } : libraryView;
  return { id, name, mode: scope.mode, scopeId: scope.id || null, filters: dashboardFilters(), sort: dashboardSort() };
}

function editSavedView(view) {
  const name = element("input");
  name.value = view?.name || "";
  name.required = true;
  openDialog(view ? "Renommer la vue" : "Enregistrer cette vue", [field("Nom", name)],
    () => writeSavedView(view ? { ...view, name: name.value } : snapshotView(name.value)));
}

function setupCommandPalette() {
  const dialog = byId("command-palette"), query = byId("palette-query");
  const results = byId("palette-results");
  let active = 0;
  let commands = [];
  function render() {
    const text = normalizeSearch(query.value.trim());
    const groups = [
      ["Sections et actions", [
        ...Object.entries(viewLabels).map(([mode, label]) => [label, () => navigate(mode)]),
        ["Ajouter une ressource", () => editResource()], ["Créer une collection", () => editCollection(null)]
      ].filter(([label]) => normalizeSearch(label).includes(text))],
      ["Ressources", searchResources(query.value, { state: libraryState, index: librarySearchIndex }).slice(0, 8)
        .map(({ card }) => [card.title, () => openResourceDetails(card.id, document.querySelector("#library-tools > summary"))])],
      ["Collections", libraryState.collections.map(item => [pathTo(libraryState.collections, item.id).map(part => part.name).join(" › "), item.id])
        .filter(([label]) => normalizeSearch(label).includes(text)).slice(0, 6).map(([label, id]) => [label, () => navigate("collection", id)])],
      ["Tags", libraryState.tags.filter(tag => tag.normalizedName.includes(text)).slice(0, 6).map(tag => [tag.name, () => navigate("tag", tag.id)])]
    ];
    commands = [];
    results.replaceChildren();
    for (const [label, entries] of groups) {
      if (!entries.length) continue;
      results.append(element("h3", label));
      for (const [name, action] of entries) {
        const item = button(name, () => { dialog.close(); action(); });
        commands.push(item);
        results.append(item);
      }
    }
    if (!commands.length) results.append(element("p", "Aucun résultat."));
    active = 0;
    commands[0]?.classList.add("palette-active");
  }
  function open() {
    if (dialog.open || libraryDialog.open) return;
    query.value = "";
    render();
    dialog.showModal();
    query.focus();
  }
  byId("open-palette").addEventListener("click", open);
  document.addEventListener("keydown", event => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "k" && !libraryDialog.open) {
      if (/^(TEXTAREA|SELECT)$/.test(event.target.tagName) || event.target.isContentEditable) return;
      event.preventDefault();
      open();
    }
  });
  query.addEventListener("input", render);
  dialog.addEventListener("keydown", event => {
    if (!commands.length) return;
    if (event.key === "Enter" && event.target === query) {
      event.preventDefault();
      commands[active].click();
    } else if (["ArrowDown", "ArrowUp"].includes(event.key)) {
      event.preventDefault();
      commands[active].classList.remove("palette-active");
      const focused = commands.indexOf(document.activeElement);
      if (focused >= 0) active = focused;
      active = (active + (event.key === "ArrowDown" ? 1 : -1) + commands.length) % commands.length;
      commands[active].classList.add("palette-active");
      if (event.target === query) commands[active].scrollIntoView({ block: "nearest" });
      else commands[active].focus();
    }
  });
}
