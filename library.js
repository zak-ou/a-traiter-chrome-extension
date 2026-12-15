const byId = id => document.getElementById(id);
const libraryDialog = byId("library-dialog");
const selectedResources = new Set();
const collapsed = new Set();
const tagFilterControl = tagPicker(byId("tag-filter"));
let libraryState = { collections: [], tags: [], resources: [] };
let libraryView = { mode: "all" };
let visibleResources = [];
let librarySearchIndex = new Map();
let dashboardStats = libraryStatistics(libraryState);
let resultsPage = 0;
const resultsPerPage = 40;
let saveDialog;
let refreshRevision = 0;

function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(text, action) {
  const node = element("button", text);
  node.type = "button";
  node.addEventListener("click", action);
  return node;
}

function menu(label, ...actions) {
  const node = element("details");
  const heading = element("summary", "Actions");
  heading.setAttribute("aria-label", `Actions pour ${label}`);
  const buttons = element("div");
  buttons.className = "menu-buttons";
  buttons.append(...actions);
  node.append(heading, buttons);
  node.addEventListener("contextmenu", event => {
    event.preventDefault();
    node.open = true;
    buttons.firstElementChild.focus();
  });
  return node;
}

function field(label, input) {
  const node = element("label", label);
  node.append(input);
  return node;
}

function choices(entries, first) {
  const select = element("select");
  if (first !== undefined) select.add(new Option(first, ""));
  for (const [value, label] of entries) select.add(new Option(label, value));
  return select;
}

function colorDot(value) {
  const dot = element("span");
  dot.className = "entity-color";
  dot.style.backgroundColor = value;
  dot.setAttribute("aria-hidden", "true");
  return dot;
}

function openDialog(title, fields, submit, action = "Enregistrer") {
  byId("dialog-heading").textContent = title;
  byId("dialog-fields").replaceChildren(...fields);
  byId("dialog-error").textContent = "";
  byId("dialog-submit").textContent = action;
  byId("dialog-submit").disabled = false;
  saveDialog = submit;
  libraryDialog.showModal();
}

byId("library-form").addEventListener("submit", async event => {
  event.preventDefault();
  const submit = byId("dialog-submit");
  submit.disabled = true;
  byId("dialog-cancel").disabled = true;
  byId("dialog-error").textContent = "";
  try {
    await saveDialog();
    libraryDialog.close();
    byId("library-message").textContent = "Modifications enregistrées.";
  } catch (error) {
    byId("dialog-error").textContent = error.message;
  } finally {
    submit.disabled = false;
    byId("dialog-cancel").disabled = false;
  }
});
byId("dialog-cancel").addEventListener("click", () => libraryDialog.close());
libraryDialog.addEventListener("cancel", event => {
  if (byId("dialog-submit").disabled) event.preventDefault();
});

function navigate(mode, id, reset = true) {
  if ((mode === "collection" && !libraryState.collections.some(item => item.id === id)) ||
      (mode === "tag" && !libraryState.tags.some(item => item.id === id))) mode = "all";
  libraryView = { mode, id };
  selectedResources.clear();
  resultsPage = 0;
  byId("library-message").textContent = "";
  if (reset) setDashboardFilters();
  if (mode === "recent" || mode === "viewed") {
    byId("sort-field").value = mode === "recent" ? "createdAt" : "lastViewedAt";
    byId("sort-direction").value = "desc";
  } else if (reset) {
    byId("sort-field").value = dashboardPreferences.sortField;
    byId("sort-direction").value = dashboardPreferences.sortDirection;
  }
  renderNavigation();
  renderResources();
}

const viewLabels = {
  overview: "Vue d’ensemble", inbox: "Sans collection", all: "Toutes les ressources",
  favorites: "Favoris", recent: "Ajouts récents", viewed: "Consultations récentes",
  tags: "Tags", archived: "Archives", settings: "Paramètres"
};

function renderNavigation() {
  const primary = ["all", "inbox", "favorites", "archived"];
  const makeItem = mode => {
    const item = button(viewLabels[mode], () => navigate(mode));
    if (libraryView.mode === mode) item.setAttribute("aria-current", "page");
    if (mode === "inbox") addDropTarget(item, null);
    return item;
  };
  byId("library-nav").replaceChildren(...primary.map(makeItem));
  byId("library-extra-nav").replaceChildren(...Object.keys(viewLabels).filter(mode => !primary.includes(mode)).map(makeItem));
  const path = libraryView.mode === "collection" ? pathTo(libraryState.collections, libraryView.id) : [];
  const tag = libraryView.mode === "tag" ? libraryState.tags.find(item => item.id === libraryView.id) : null;
  byId("view-title").textContent = path.at(-1)?.name || tag?.name || viewLabels[libraryView.mode] || viewLabels.all;
  byId("breadcrumbs").replaceChildren();
  if (path.length) byId("breadcrumbs").append(button("Bibliothèque", () => navigate("all")),
    ...path.map(item => button(item.name, () => navigate("collection", item.id))));
  byId("collection-tree").replaceChildren(...collectionTree(libraryState.collections).map(renderCollection));
  if (!libraryState.collections.length) byId("collection-tree").textContent = "Aucune collection.";
  renderTags();
}

function renderCollection(item) {
  const container = element("div");
  container.className = "tree-item";
  const row = element("div");
  row.className = "tree-row";
  const direct = dashboardStats.collections[item.id] || 0;
  const subtree = new Set(descendantsOf(libraryState.collections, item.id).map(child => child.id));
  const descendants = [...subtree].reduce((sum, id) => sum + (dashboardStats.collections[id] || 0), 0);
  const pending = [...subtree, item.id].reduce((sum, id) => sum + (dashboardStats.pendingCollections[id] || 0), 0);
  const link = button(`${collectionIcons[item.icon] || "▣"} ${item.name} · ${direct} / ${descendants} · ${pending} à traiter`,
    () => navigate("collection", item.id));
  link.prepend(colorDot(item.color));
  link.title = [item.description, `${direct} ici, ${descendants} dans les sous-collections`].filter(Boolean).join(" · ");
  if (libraryView.mode === "collection" && libraryView.id === item.id) link.setAttribute("aria-current", "page");
  row.append(link);
  const actions = menu(item.name, button("Modifier", () => editCollection(item)),
    button("Sous-collection", () => editCollection(null, item.id)),
    button("Fusionner", () => transferDialog(item, true)),
    button("Supprimer", () => transferDialog(item, false)));
  container.append(row, actions);
  row.addEventListener("contextmenu", event => {
    event.preventDefault();
    actions.open = true;
    actions.querySelector("button").focus();
  });
  if (item.children.length) {
    const children = element("details");
    children.className = "tree-children";
    children.open = !collapsed.has(item.id);
    children.append(element("summary", "Sous-collections"), ...item.children.map(renderCollection));
    children.addEventListener("toggle", () => {
      if (children.open) collapsed.delete(item.id);
      else collapsed.add(item.id);
    });
    container.append(children);
  }
  addDropTarget(row, item.id);
  row.draggable = true;
  row.addEventListener("dragstart", event => event.dataTransfer.setData("application/x-a-traiter-collection", item.id));
  return container;
}

function renderTags(container = byId("tag-list"), input = byId("tag-search")) {
  const query = normalizedName(input.value);
  const tags = libraryState.tags.map(tag => ({
    ...tag, count: dashboardStats.tags[tag.id] || 0
  })).filter(tag => tag.normalizedName.includes(query))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "fr"));
  container.replaceChildren(...tags.map(tag => {
    const row = element("div");
    const link = button(`${tag.name} · ${tag.count || "inutilisé"}`, () => navigate("tag", tag.id));
    link.prepend(colorDot(tag.color));
    if (libraryView.mode === "tag" && libraryView.id === tag.id) link.setAttribute("aria-current", "page");
    row.append(link, menu(tag.name, button("Modifier", () => editTag(tag)),
      button("Fusionner", () => tagTransfer(tag, true)), button("Supprimer", () => tagTransfer(tag, false))));
    return row;
  }));
  if (!tags.length) container.textContent = "Aucun tag correspondant.";
}

function editCollection(item, parentId = null) {
  const name = element("input");
  name.required = true;
  name.value = item?.name || "";
  const description = element("textarea");
  description.value = item?.description || "";
  const parent = element("select");
  const excluded = new Set(item ? [item.id, ...descendantsOf(libraryState.collections, item.id).map(child => child.id)] : []);
  collectionOptions(parent, libraryState.collections, "Racine", excluded);
  parent.value = item?.parentId || parentId || "";
  const color = element("input");
  color.type = "color";
  color.value = item?.color || "#6366f1";
  const icon = choices(Object.entries(collectionIcons));
  icon.value = item?.icon || "folder";
  const order = element("input");
  order.type = "number";
  order.value = item?.sortOrder ?? 0;
  openDialog(item ? "Modifier la collection" : "Créer une collection", [
    field("Nom", name), field("Description", description), field("Collection parente", parent),
    field("Couleur ", color), field("Icône", icon), field("Ordre d’affichage", order)
  ], async () => collectionManager.save({
    name: name.value, description: description.value, parentId: parent.value,
    color: color.value, icon: icon.value, sortOrder: order.valueAsNumber
  }, item?.id));
}

function transferDialog(item, merging) {
  const target = element("select");
  const childrenTarget = element("select");
  const children = childrenOf(libraryState.collections, item.id);
  const exclude = new Set([item.id, ...descendantsOf(libraryState.collections, item.id).map(child => child.id)]);
  collectionOptions(target, libraryState.collections, merging ? "Choisir une cible" : "Inbox · Non classées", exclude);
  collectionOptions(childrenTarget, libraryState.collections, "Racine", exclude);
  if (!merging) childrenTarget.value = item.parentId || "";
  const count = libraryState.resources.filter(card => card.collectionId === item.id).length;
  const conflicts = element("div");
  const conflictsById = new Map();
  function renderConflicts() {
    conflicts.replaceChildren();
    conflictsById.clear();
    if (merging && !target.value) return;
    const reserved = childrenOf(libraryState.collections, (merging ? target.value : childrenTarget.value) || null)
      .filter(child => child.id !== item.id);
    for (const child of children) {
      if (!reserved.some(other => normalizedName(other.name) === normalizedName(child.name))) continue;
      const name = element("input");
      name.required = true;
      name.placeholder = child.name;
      conflictsById.set(child.id, name);
      conflicts.append(field(`Nouveau nom pour « ${child.name} »`, name));
    }
  }
  target.addEventListener("change", renderConflicts);
  childrenTarget.addEventListener("change", renderConflicts);
  renderConflicts();
  openDialog(`${merging ? "Fusionner" : "Supprimer"} « ${item.name} »`, [
    element("p", `${count} ressource(s) et ${children.length} sous-collection(s) à déplacer. Les ressources et leur statut seront conservés.`),
    field(merging ? "Collection cible" : "Destination des ressources", target),
    ...(!merging && children.length ? [field("Destination des sous-collections", childrenTarget)] : []),
    conflicts
  ], async () => {
    const names = Object.fromEntries([...conflictsById].map(([id, input]) => [id, input.value]));
    if (merging) await collectionManager.merge(item.id, target.value, names);
    else await collectionManager.remove(item.id, { resourceTarget: target.value || null, childTarget: childrenTarget.value || null, childNames: names });
  }, merging ? "Confirmer la fusion" : "Confirmer la suppression");
}

function editTag(tag) {
  const name = element("input");
  name.required = true;
  name.value = tag?.name || "";
  const color = element("input");
  color.type = "color";
  color.value = tag?.color || "#22a06b";
  const description = element("textarea");
  description.value = tag?.description || "";
  openDialog(tag ? "Modifier le tag" : "Créer un tag", [
    field("Nom", name), field("Couleur ", color), field("Description", description)
  ], async () => tagManager.save({ name: name.value, color: color.value, description: description.value }, tag?.id));
}

function tagTransfer(tag, merging) {
  const alias = name => normalizedName(name).replace(/[\s\p{Pd}]+/gu, "");
  const candidates = libraryState.tags.filter(other => other.id !== tag.id);
  const target = choices(candidates.map(other => [other.id, other.name]), "Choisir un tag");
  target.required = merging;
  const suggestion = candidates.find(other => alias(other.name) === alias(tag.name));
  if (suggestion) target.value = suggestion.id;
  openDialog(`${merging ? "Fusionner" : "Supprimer"} « ${tag.name} »`, [
    element("p", `${tag.count} ressource(s) associée(s) seront conservées.`),
    ...(merging ? [field("Tag cible", target)] : [])
  ], async () => merging ? tagManager.merge(tag.id, target.value) : tagManager.remove(tag.id),
  merging ? "Confirmer la fusion" : "Confirmer la suppression");
}

function updateSelection() {
  const count = visibleResources.filter(card => selectedResources.has(card.id)).length;
  const select = byId("all-resources");
  select.disabled = !visibleResources.length;
  select.checked = Boolean(count) && count === visibleResources.length;
  select.indeterminate = count > 0 && count < visibleResources.length;
  byId("select-all-row").hidden = !visibleResources.length;
  byId("selection-actions").hidden = count === 0;
  byId("bulk-edit").disabled = count === 0;
  byId("bulk-ask").disabled = count === 0;
  byId("bulk-analyze").disabled = count === 0 || Boolean(analysisBatch);
  byId("bulk-edit").textContent = count ? `Actions groupées (${count})` : "Actions groupées";
}

function renderResources() {
  const { mode, id } = libraryView;
  byId("overview").hidden = mode !== "overview";
  byId("settings").hidden = mode !== "settings";
  byId("ai-settings").hidden = mode !== "settings";
  byId("tag-directory").hidden = mode !== "tags";
  byId("resource-browser").hidden = ["overview", "settings", "tags"].includes(mode);
  if (mode === "overview") return renderOverview();
  if (mode === "settings") {
    renderSettings();
    return openAISettings();
  }
  if (mode === "tags") return renderTags(byId("directory-tags"), byId("directory-tag-search"));
  const filters = dashboardFilters();
  byId("state").disabled = mode === "archived";
  byId("collection-filter").disabled = mode === "collection" || mode === "inbox";
  const collectionId = mode === "collection" ? id : mode === "inbox" ? null
    : filters.collection === "*" ? undefined : filters.collection || null;
  visibleResources = searchResources(filters.query, {
    state: libraryState, index: librarySearchIndex,
    filters: {
      ...filters, collectionId, status: mode === "archived" ? "ARCHIVED" : filters.status,
      requiredTag: mode === "tag" ? id : null, favorite: mode === "favorites" || filters.favorite,
      viewedOnly: mode === "viewed",
      addedSince: filters.added ? new Date(filters.added + "T00:00:00").getTime() : null,
      viewedSince: filters.viewed ? new Date(filters.viewed + "T00:00:00").getTime() : null
    }, sort: dashboardSort()
  }).map(result => result.card);
  const pageCount = Math.max(1, Math.ceil(visibleResources.length / resultsPerPage));
  resultsPage = Math.min(resultsPage, pageCount - 1);
  const rows = visibleResources.slice(resultsPage * resultsPerPage, (resultsPage + 1) * resultsPerPage);
  const layout = byId("layout-mode").value;
  const list = byId("library-resources");
  const tableMode = rows.length > 0 && layout === "table";
  list.hidden = tableMode;
  list.dataset.layout = layout;
  byId("table-scroll").hidden = !tableMode;
  list.replaceChildren(...(!tableMode ? rows.map(card => renderResource(card)) : []));
  if (!rows.length) list.append(element("li", "Aucune ressource. Ajuste les filtres ou ajoute une fiche."));
  byId("resource-table").tBodies[0].replaceChildren(...(tableMode ? rows.map(card => renderResource(card, true)) : []));
  byId("result-count").textContent = `${visibleResources.length} résultat(s)`;
  byId("pagination").hidden = pageCount === 1;
  byId("page-label").textContent = `Page ${resultsPage + 1} sur ${pageCount}`;
  byId("previous-page").disabled = resultsPage === 0;
  byId("next-page").disabled = resultsPage + 1 >= pageCount;
  renderFilterChips(filters);
  updateSelection();
}

function resetResultsPage() {
  resultsPage = 0;
  renderResources();
}

function renderResource(card, table = false) {
  const item = element(table ? "tr" : "li");
  const check = element("input");
  check.type = "checkbox";
  check.setAttribute("aria-label", `Sélectionner ${card.title}`);
  check.checked = selectedResources.has(card.id);
  check.addEventListener("change", () => {
    if (check.checked) selectedResources.add(card.id);
    else selectedResources.delete(card.id);
    updateSelection();
  });
  const title = button(card.title, event => openResourceDetails(card.id, event.currentTarget));
  title.className = "resource-title";
  const path = pathTo(libraryState.collections, card.collectionId).map(part => part.name).join(" › ");
  const tags = libraryState.tags.filter(tag => card.tagIds?.includes(tag.id)).map(tag => tag.name);
  const type = resourceTypes[resourceType(card.type)][0];
  const status = resourceStatuses[card.status];
  const priority = resourcePriorities[card.priority];
  const date = displayDate(card.createdAt);
  const link = resourceLink(card, "Ouvrir le lien");
  const actions = menu(card.title, ...(link ? [link] : []), button("Collection et tags", () => editResourcePlacement(card)));
  const analysisState = analysisIndicators.get(card.id);
  if (analysisState?.run) {
    actions.firstElementChild.textContent = analysisStatusLabels[analysisState.run.status] || "Actions";
    actions.querySelector(".menu-buttons").append(button("Voir l’analyse", () => openResourceDetails(card.id)));
  }
  if (table) {
    for (const content of [check, title, type, path || viewLabels.inbox, tags.join(", "), status, priority, date, actions]) {
      const cell = element("td");
      cell.append(content || "");
      item.append(cell);
    }
  } else {
    const head = element("div");
    head.className = "resource-row";
    head.append(check);
    const favicon = resourceFavicon(card);
    if (favicon) {
      const icon = element("img");
      icon.alt = "";
      icon.className = "resource-favicon";
      icon.referrerPolicy = "no-referrer";
      icon.loading = "lazy";
      icon.addEventListener("error", () => icon.remove(), { once: true });
      icon.src = favicon;
      head.append(icon);
    }
    head.append(title, actions);
    item.append(head, element("p", [type, card.domain, status, priority, date, card.favorite ? "Favori" : ""].filter(Boolean).join(" · ")));
    if (card.description) item.append(element("p", card.description));
    item.append(element("p", [path || viewLabels.inbox, ...tags].join(" · ")));
  }
  item.draggable = true;
  item.addEventListener("dragstart", event => {
    const ids = check.checked ? visibleResources.filter(entry => selectedResources.has(entry.id)).map(entry => entry.id) : [card.id];
    event.dataTransfer.setData("application/x-a-traiter-resources", JSON.stringify(ids));
  });
  return item;
}

function editResourcePlacement(card) {
  const host = element("div");
  const controls = placementControls(host);
  controls.refresh(libraryState);
  controls.value = card;
  openDialog(card.title, [host], () => {
    const placement = controls.value;
    const changes = {};
    if (placement.collectionId !== (card.collectionId || null)) changes.collectionId = placement.collectionId;
    if (JSON.stringify(placement.tagIds) !== JSON.stringify(card.tagIds || [])) changes.tagIds = placement.tagIds;
    if (Object.keys(changes).length) return resourceManager.update(card.id, changes);
  });
}

function bulkEdit(ids) {
  const action = choices([
    ["move", "Déplacer vers une collection"], ["add", "Ajouter des tags"], ["remove", "Retirer des tags"],
    ["status", "Changer le statut"], ["priority", "Changer la priorité"],
    ["favorite", "Ajouter aux favoris"], ["archive", "Archiver"], ["restore", "Restaurer"], ["delete", "Supprimer"]
  ]);
  const options = element("div");
  let buildChanges;
  function updateAction() {
    options.replaceChildren();
    if (action.value === "move") {
      const select = element("select");
      collectionOptions(select, libraryState.collections);
      options.append(field("Destination", select));
      buildChanges = () => ({ collectionId: select.value || null });
    } else if (action.value === "add" || action.value === "remove") {
      const picker = tagPicker(options);
      picker.refresh(libraryState.tags);
      buildChanges = () => {
        if (!picker.value.length) throw new Error("Sélectionne au moins un tag.");
        return { [action.value === "add" ? "addTags" : "removeTags"]: picker.value };
      };
    } else if (action.value === "status" || action.value === "priority") {
      const selectingStatus = action.value === "status";
      const select = choices(Object.entries(selectingStatus ? resourceStatuses : resourcePriorities), selectingStatus ? undefined : "Sans priorité");
      options.append(field(selectingStatus ? "Statut" : "Priorité", select));
      buildChanges = () => ({ [action.value]: select.value || null });
    } else if (action.value === "delete") {
      const check = element("input");
      check.type = "checkbox";
      check.required = true;
      options.append(field(" Confirmer la suppression définitive", check));
    } else {
      buildChanges = () => action.value === "favorite" ? { favorite: true } : { status: "ARCHIVED" };
    }
  }
  action.addEventListener("change", updateAction);
  updateAction();
  openDialog(`Modifier ${ids.length} ressource(s)`, [field("Action", action), options], async () => {
    if (action.value === "delete") await resourceManager.removeMany(ids);
    else if (action.value === "restore") await changeResources(ids, { restore: true });
    else await changeResources(ids, buildChanges());
    selectedResources.clear();
    updateSelection();
  }, "Appliquer");
}

function addDropTarget(node, id) {
  const resourceType = "application/x-a-traiter-resources";
  const folderType = "application/x-a-traiter-collection";
  node.addEventListener("dragover", event => {
    if (!event.dataTransfer.types.some(type => type === resourceType || type === folderType)) return;
    event.preventDefault();
    node.classList.add("drop-target");
  });
  node.addEventListener("dragleave", () => node.classList.remove("drop-target"));
  node.addEventListener("drop", async event => {
    event.preventDefault();
    node.classList.remove("drop-target");
    try {
      const ids = event.dataTransfer.getData(resourceType);
      const collectionId = event.dataTransfer.getData(folderType);
      if (ids) {
        const list = JSON.parse(ids);
        if (!Array.isArray(list) || !list.every(value => typeof value === "string")) return;
        await changeResources(list, { collectionId: id });
      } else if (collectionId) await collectionManager.move(collectionId, id);
      byId("library-message").textContent = "Déplacement enregistré.";
    } catch (error) {
      byId("library-message").textContent = error.message;
    }
  });
}

async function refreshLibrary() {
  const revision = ++refreshRevision;
  try {
    const latest = await readLibrary();
    if (revision !== refreshRevision) return;
    libraryState = latest;
    librarySearchIndex = buildSearchIndex(latest);
    dashboardStats = libraryStatistics(latest);
    if ((libraryView.mode === "collection" && !latest.collections.some(item => item.id === libraryView.id)) ||
        (libraryView.mode === "tag" && !latest.tags.some(item => item.id === libraryView.id))) libraryView = { mode: "all" };
    tagFilterControl.refresh(latest.tags);
    const collection = byId("collection-filter");
    const previousCollection = collection.value;
    collectionOptions(collection, latest.collections);
    collection.prepend(new Option("Toutes les collections", "*"));
    collection.value = previousCollection === "" && collection.dataset.initialized ? "" :
      latest.collections.some(item => item.id === previousCollection) ? previousCollection : "*";
    collection.dataset.initialized = "true";
    if (activeDetailsId && latest.resources.some(card => card.id === activeDetailsId)) openResourceDetails(activeDetailsId, null, false);
    else if (activeDetailsId) closeResourceDetails(false);
    renderNavigation();
    renderResources();
  } catch (error) {
    byId("library-message").textContent = error.message;
  }
}

for (const [id, entries] of [
  ["kind", Object.entries(resourceTypes).map(([key, [label]]) => [key, label])],
  ["state", Object.entries(resourceStatuses)], ["rank", Object.entries(resourcePriorities)]
]) for (const [value, label] of entries) byId(id).add(new Option(label, value));
for (const id of Object.keys(dashboardFilterFields).filter(id => id !== "query")) {
  byId(id).addEventListener("change", resetResultsPage);
}
byId("tag-filter").addEventListener("tagschange", resetResultsPage);
let searchTimer;
byId("query").addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    if (["overview", "settings", "tags"].includes(libraryView.mode)) navigate("all", null, false);
    resetResultsPage();
  }, 120);
});
byId("tag-search").addEventListener("input", () => renderTags());
byId("directory-tag-search").addEventListener("input", () => renderTags(byId("directory-tags"), byId("directory-tag-search")));
byId("new-collection").addEventListener("click", () => editCollection(null, libraryView.mode === "collection" ? libraryView.id : null));
byId("new-tag").addEventListener("click", () => editTag(null));
byId("bulk-edit").addEventListener("click", () => bulkEdit(visibleResources.filter(card => selectedResources.has(card.id)).map(card => card.id)));
byId("all-resources").addEventListener("change", event => {
  for (const card of visibleResources) {
    if (event.target.checked) selectedResources.add(card.id);
    else selectedResources.delete(card.id);
  }
  renderResources();
});
let libraryRefreshTimer;
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes[savedViewsKey]) {
    savedViews = changes[savedViewsKey].newValue || [];
    renderSavedViews();
  }
  if (changes[preferencesKey]) {
    const previous = dashboardPreferences;
    dashboardPreferences = { ...defaultPreferences, ...changes[preferencesKey].newValue };
    if (previous.layout !== dashboardPreferences.layout) byId("layout-mode").value = dashboardPreferences.layout;
    if (previous.sortField !== dashboardPreferences.sortField) byId("sort-field").value = dashboardPreferences.sortField;
    if (previous.sortDirection !== dashboardPreferences.sortDirection) byId("sort-direction").value = dashboardPreferences.sortDirection;
    renderResources();
  }
  if (Object.keys(changes).some(key => key === libraryKey || key.startsWith(cardKeyPrefix))) {
    clearTimeout(libraryRefreshTimer);
    libraryRefreshTimer = setTimeout(refreshLibrary, 60);
  }
});
for (const [field, label] of Object.entries(searchSorts)) byId("sort-field").add(new Option(label, field));
for (const [id, key] of [["sort-field", "sortField"], ["sort-direction", "sortDirection"], ["layout-mode", "layout"]]) {
  byId(id).addEventListener("change", () => {
    runDashboardAction(() => savePreferences({ [key]: byId(id).value }));
    resetResultsPage();
  });
}
byId("sidebar-toggle").addEventListener("click", event => {
  const sidebar = byId("library-sidebar");
  sidebar.hidden = !sidebar.hidden;
  event.currentTarget.setAttribute("aria-expanded", String(!sidebar.hidden));
});
const libraryTools = byId("library-tools");
libraryTools.addEventListener("click", event => {
  if (!event.target.closest("button")) return;
  libraryTools.open = false;
  libraryTools.querySelector("summary").focus();
}, {capture: true});
libraryTools.addEventListener("keydown", event => {
  if (event.key === "Escape" && libraryTools.open) {
    libraryTools.open = false;
    libraryTools.querySelector("summary").focus();
  }
});
document.addEventListener("click", event => {
  if (!libraryTools.contains(event.target)) libraryTools.open = false;
});
byId("previous-page").addEventListener("click", () => { resultsPage--; renderResources(); });
byId("next-page").addEventListener("click", () => { resultsPage++; renderResources(); });
byId("close-resource").addEventListener("click", () => closeResourceDetails());
byId("new-resource").addEventListener("click", () => {
  const url = element("input");
  url.type = "url";
  url.required = true;
  openDialog("Ajouter un lien", [field("URL du lien", url)], async () => {
    const result = await chrome.runtime.sendMessage({type:"CAPTURE_LINKS", links:[{url:url.value, source:"PASTED_URL"}]});
    const item = result?.items?.[0];
    if (!item || item.error) throw Error(item?.error || "Enregistrement impossible.");
    if (item.duplicate) throw Error("Ce lien existe déjà dans la bibliothèque.");
  });
});

function openLinkedResource() {
  const params = new URLSearchParams(location.hash.slice(1));
  const card = libraryState.resources.find(item => item.id === params.get("resource"));
  if (!card) return;
  if (params.get("mode") === "edit") editResource(card);
  else if (params.get("mode") === "placement") editResourcePlacement(card);
  else openResourceDetails(card.id);
  history.replaceState(null, "", location.pathname + location.search);
}
window.addEventListener("hashchange", openLinkedResource);
byId("save-view").addEventListener("click", () => editSavedView());
setupCommandPalette();

Promise.all([readPreferences(), readSavedViews(), migrateLibraryTags()]).then(async ([preferences, views]) => {
  dashboardPreferences = preferences;
  savedViews = views;
  renderSavedViews();
  byId("layout-mode").value = preferences.layout;
  byId("sort-field").value = preferences.sortField;
  byId("sort-direction").value = preferences.sortDirection;
  libraryView = { mode: Object.hasOwn(viewLabels, preferences.home) ? preferences.home : "all" };
  await refreshLibrary();
  openLinkedResource();
}).then(() => {
  if (byId("library-message").textContent === "Chargement…") byId("library-message").textContent = "";
}).catch(error => { byId("library-message").textContent = error.message; });
