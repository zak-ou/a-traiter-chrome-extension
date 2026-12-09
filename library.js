const byId = id => document.getElementById(id);
const libraryDialog = byId("library-dialog");
const selectedResources = new Set();
const collapsed = new Set();
const tagFilterControl = tagPicker(byId("tag-filter"));
let libraryState = { collections: [], tags: [], resources: [] };
let libraryView = { mode: "all" };
let visibleResources = [];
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

function navigate(mode, id) {
  libraryView = { mode, id };
  selectedResources.clear();
  byId("library-message").textContent = "";
  byId("state").value = "";
  renderNavigation();
  renderResources();
}

const viewLabels = { all: "Toutes les ressources", inbox: "Inbox · Non classées", favorites: "Favoris", archived: "Archives" };

function renderNavigation() {
  byId("library-nav").replaceChildren(...Object.entries(viewLabels).map(([mode, label]) => {
    const item = button(label, () => navigate(mode));
    if (libraryView.mode === mode) item.setAttribute("aria-current", "page");
    if (mode === "inbox") addDropTarget(item, null);
    return item;
  }));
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
  const direct = libraryState.resources.filter(card => card.collectionId === item.id);
  const subtree = new Set(descendantsOf(libraryState.collections, item.id).map(child => child.id));
  const descendants = libraryState.resources.filter(card => subtree.has(card.collectionId));
  const pending = [...direct, ...descendants].filter(card => resourceView(card.status) === "pending").length;
  const link = button(`${collectionIcons[item.icon] || "▣"} ${item.name} · ${direct.length} / ${descendants.length} · ${pending} à traiter`,
    () => navigate("collection", item.id));
  link.prepend(colorDot(item.color));
  link.title = [item.description, `${direct.length} ici, ${descendants.length} dans les sous-collections`].filter(Boolean).join(" · ");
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

function renderTags() {
  const query = normalizedName(byId("tag-search").value);
  const tags = libraryState.tags.map(tag => ({
    ...tag, count: libraryState.resources.filter(card => card.tagIds?.includes(tag.id)).length
  })).filter(tag => tag.normalizedName.includes(query))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "fr"));
  byId("tag-list").replaceChildren(...tags.map(tag => {
    const row = element("div");
    const link = button(`${tag.name} · ${tag.count || "inutilisé"}`, () => navigate("tag", tag.id));
    link.prepend(colorDot(tag.color));
    if (libraryView.mode === "tag" && libraryView.id === tag.id) link.setAttribute("aria-current", "page");
    row.append(link, menu(tag.name, button("Modifier", () => editTag(tag)),
      button("Fusionner", () => tagTransfer(tag, true)), button("Supprimer", () => tagTransfer(tag, false))));
    return row;
  }));
  if (!tags.length) byId("tag-list").textContent = "Aucun tag correspondant.";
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
  byId("bulk-edit").disabled = count === 0;
  byId("bulk-edit").textContent = count ? `Actions groupées (${count})` : "Actions groupées";
}

function renderResources() {
  const { mode, id } = libraryView;
  const collectionId = mode === "collection" ? id : mode === "inbox" ? null : undefined;
  const tags = [...new Set([...tagFilterControl.value, ...(mode === "tag" ? [id] : [])])];
  const status = byId("state").value || (mode === "archived" ? "ARCHIVED" : "");
  const scoped = libraryResources(libraryState, {
    collectionId, includeDescendants: byId("descendants").checked,
    tagIds: tags, tagMode: byId("tag-mode").value, withoutTags: byId("without-tags").checked
  });
  visibleResources = filterResources(scoped, {
    query: byId("query").value, type: byId("kind").value, status,
    priority: byId("rank").value, favorite: mode === "favorites" || byId("only-favorites").checked
  });
  const list = byId("library-resources");
  list.replaceChildren(...visibleResources.map(renderResource));
  if (!visibleResources.length) list.append(element("li", "Aucune ressource dans cette vue."));
  updateSelection();
}

function renderResource(card) {
  const item = element("li");
  const check = element("input");
  check.type = "checkbox";
  check.checked = selectedResources.has(card.id);
  check.addEventListener("change", () => {
    if (check.checked) selectedResources.add(card.id);
    else selectedResources.delete(card.id);
    updateSelection();
  });
  const title = field(` ${card.title}`, check);
  title.prepend(check);
  if (isWebLink(card.link)) {
    const link = element("a", " Ouvrir le lien");
    link.href = card.link;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    item.append(title, link);
  } else item.append(title);
  const path = pathTo(libraryState.collections, card.collectionId).map(part => part.name).join(" › ");
  const tags = libraryState.tags.filter(tag => card.tagIds?.includes(tag.id)).map(tag => tag.name);
  item.append(element("p", [resourceTypes[resourceType(card.type)][0], resourceStatuses[card.status], path || viewLabels.inbox, ...tags].join(" · ")));
  if (card.note) item.append(element("p", card.note));
  item.append(menu(card.title, button("Collection et tags", () => editResourcePlacement(card))));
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
    ["favorite", "Ajouter aux favoris"], ["archive", "Archiver"]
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
    } else {
      buildChanges = () => action.value === "favorite" ? { favorite: true } : { status: "ARCHIVED" };
    }
  }
  action.addEventListener("change", updateAction);
  updateAction();
  openDialog(`Modifier ${ids.length} ressource(s)`, [field("Action", action), options], async () => {
    await changeResources(ids, buildChanges());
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
    if ((libraryView.mode === "collection" && !latest.collections.some(item => item.id === libraryView.id)) ||
        (libraryView.mode === "tag" && !latest.tags.some(item => item.id === libraryView.id))) libraryView = { mode: "all" };
    tagFilterControl.refresh(latest.tags);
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
for (const id of ["kind", "state", "rank", "only-favorites", "descendants", "tag-mode", "without-tags"]) {
  byId(id).addEventListener("change", renderResources);
}
byId("tag-filter").addEventListener("tagschange", renderResources);
byId("query").addEventListener("input", renderResources);
byId("tag-search").addEventListener("input", renderTags);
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
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && Object.keys(changes).some(key => key === libraryKey || key.startsWith(cardKeyPrefix))) refreshLibrary();
});
migrateLibraryTags().then(refreshLibrary).then(() => {
  if (byId("library-message").textContent === "Chargement…") byId("library-message").textContent = "";
}).catch(error => { byId("library-message").textContent = error.message; });
