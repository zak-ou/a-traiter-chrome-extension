const form = document.querySelector("#card-form");
const toggleFormButton = document.querySelector("#toggle-form");
const titleInput = document.querySelector("#title");
const linkInput = document.querySelector("#link");
const captureButton = document.querySelector("#capture-page");
const aiCaptureButton = document.querySelector("#capture-ai");
const aiOrganization = document.querySelector("#capture-ai-organization");
let aiOrganizationChoices = [];
const pauseCapture = document.querySelector("#pause-capture");
let captureInProgress = false;
const saveButton = form.querySelector('button[type="submit"]');
const formTitle = document.querySelector("#form-title");
const cancelEditButton = document.querySelector("#cancel-edit");
const deleteDialog = document.querySelector("#delete-dialog");
const deleteMessage = document.querySelector("#delete-message");
const feedback = document.querySelector(".feedback");
const viewButtons = document.querySelectorAll("[data-view]");
const searchInput = document.querySelector("#search");
const typeFilter = document.querySelector("#type-filter");
const statusFilter = document.querySelector("#status-filter");
const priorityFilter = document.querySelector("#priority-filter");
const favoriteFilter = document.querySelector("#favorite-filter");
const sortFilter = document.querySelector("#sort");
const emptyMessage = document.querySelector(".empty");
const cardList = document.querySelector(".cards");
const cards = new Map();
let popupCaptureDefaults = {};
async function openLibrary() {
  const url = chrome.runtime.getURL("library.html");
  try {
    const [context] = await chrome.runtime.getContexts({ contextTypes: ["TAB"], documentUrls: [url] });
    if (context?.tabId >= 0) {
      await chrome.tabs.update(context.tabId, { active: true });
      if (context.windowId >= 0) {
        await chrome.windows.update(context.windowId, { focused: true }).catch(() => {});
      }
      return;
    }
  } catch {
    // An existing tab can disappear between discovery and activation.
  }
  await chrome.tabs.create({ url });
}

document.querySelector("#open-library").addEventListener("click", async event => {
  const button = event.currentTarget;
  button.disabled = true;
  feedback.textContent = "";
  try {
    await openLibrary();
  } catch {
    feedback.textContent = "Impossible d’ouvrir la bibliothèque. Réessaie.";
  } finally {
    button.disabled = false;
  }
});
const cardPlacement = placementControls(document.querySelector("#card-placement"));
let popupCatalog = { collections: [], tags: [] };
let activeView = "pending";
let listMessage = "Chargement des fiches…";
let editingId = null;
let editSnapshot = null;
let deletingId = null;
let capturedPage = null;
let captureRevision = 0;

const emptyMessages = {
  pending: "Aucune fiche à traiter.",
  archived: "Aucune fiche archivée."
};

for (const button of viewButtons) {
  button.addEventListener("click", () => showView(button.dataset.view));
}
searchInput.addEventListener("input", renderCards);
for (const filter of [typeFilter, statusFilter, priorityFilter, favoriteFilter, sortFilter]) {
  filter.addEventListener("change", renderCards);
}
statusFilter.addEventListener("change", () => {
  if (statusFilter.value) showView(resourceView(statusFilter.value));
});

function populateTypes(select) {
  for (const [code, [label, icon]] of Object.entries(resourceTypes)) {
    select.add(new Option(`${icon} ${label}`, code));
  }
}

const typeInput = form.elements.namedItem("type");
populateTypes(typeInput);
typeInput.querySelector('[value="OTHER"]').defaultSelected = true;
typeInput.value = "OTHER";
populateTypes(typeFilter);
for (const [code, label] of Object.entries(resourceStatuses)) {
  form.elements.namedItem("status").add(new Option(label, code));
  if (code !== "COMPLETED") statusFilter.add(new Option(label, code));
}
for (const [code, label] of Object.entries(resourcePriorities)) {
  form.elements.namedItem("priority").add(new Option(label, code));
  priorityFilter.add(new Option(label, code));
}

toggleFormButton.addEventListener("click", () => {
  const shouldOpen = form.hidden;
  if (shouldOpen) {
    setFormOpen(true);
    titleInput.focus();
  } else {
    resetForm({ close: true });
  }
});

function setFormOpen(open) {
  form.hidden = !open;
  toggleFormButton.setAttribute("aria-expanded", String(open));
  toggleFormButton.classList.toggle("is-open", open);
  toggleFormButton.textContent = open ? "Fermer" : "+ Nouvelle fiche";
}

function showView(view) {
  activeView = view === "archived" ? "archived" : "pending";
  if (statusFilter.value && resourceView(statusFilter.value) !== activeView) statusFilter.value = "";
  for (const button of viewButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.view === activeView));
  }
  renderCards();
}

function updateCounts() {
  const counts = { pending: 0, done: 0, archived: 0 };
  for (const card of cards.values()) {
    counts[resourceView(card.status)]++;
  }
  for (const counter of document.querySelectorAll("[data-count]")) {
    counter.textContent = String(counts[counter.dataset.count]);
  }
}

function renderCards() {
  updateCounts();

  const filters = {
    view: activeView, query: searchInput.value.trim(), type: typeFilter.value,
    status: statusFilter.value, priority: priorityFilter.value, favorite: favoriteFilter.checked,
    sort: sortFilter.value
  };
  const visibleCards = filterResources(cards.values(), filters);

  cardList.replaceChildren(...visibleCards.map(createCardElement));
  cardList.hidden = visibleCards.length === 0;
  const noCards = filters.query || filters.type || filters.status || filters.priority || filters.favorite
    ? "Aucune fiche ne correspond aux filtres." : emptyMessages[activeView];
  emptyMessage.textContent = cardList.hidden ? listMessage || noCards : "";
  emptyMessage.hidden = !cardList.hidden;
}

function createCardElement(card) {
  const item = document.createElement("li");

  const header = document.createElement("div");
  header.className = "card-head";
  const title = document.createElement("h3");
  title.textContent = card.title;
  const type = document.createElement("span");
  type.className = "type-badge";
  type.dataset.type = card.type;
  const [label, icon] = resourceTypes[resourceType(card.type)];
  type.textContent = `${icon} ${label}`;
  header.append(title, type);
  item.append(header);

  const meta = document.createElement("p");
  meta.className = "resource-meta";
  appendFavicon(meta, card.favicon);
  const date = Number.isFinite(card.createdAt) ? new Date(card.createdAt).toLocaleDateString("fr") : "";
  meta.append([
    card.domain, resourceStatuses[card.status], resourcePriorities[card.priority], date,
    card.favorite ? "★ Favori" : ""
  ].filter(Boolean).join(" · "));
  item.append(meta);
  if (card.description) {
    const description = document.createElement("p");
    description.textContent = card.description;
    item.append(description);
  }

  if (card.note) {
    const note = document.createElement("p");
    note.className = "card-note";
    note.textContent = card.note;
    item.append(note);
  }

  if (card.link && isWebLink(card.link)) {
    const link = document.createElement("a");
    link.className = "card-link";
    link.href = card.link;
    link.textContent = card.link;
    link.title = card.link;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.addEventListener("click", () => {
      resourceManager.recordAccess(card.id).catch(console.error);
    });
    link.addEventListener("auxclick", event => {
      if (event.button === 1) resourceManager.recordAccess(card.id).catch(console.error);
    });
    item.append(link);
  }

  const actions = document.createElement("div");
  actions.className = "card-actions";
  const nextStatus = card.status === "COMPLETED" ? "INBOX" : "COMPLETED";

  const editButton = createAction("Modifier", () => startEdit(card));
  const statusButton = createAction(
    nextStatus === "COMPLETED" ? "Marquer traitée" : "Remettre à traiter",
    () => moveCard(card, nextStatus),
    "action-status"
  );
  const deleteButton = createAction("Supprimer", () => confirmDeletion(card), "action-delete");

  const favoriteButton = createAction(card.favorite ? "Retirer des favoris" : "Ajouter aux favoris",
    () => runMutation(() => resourceManager.update(card.id, { favorite: !card.favorite }), "Impossible de modifier le favori."));
  favoriteButton.setAttribute("aria-pressed", String(Boolean(card.favorite)));
  const archived = card.status === "ARCHIVED";
  const archiveButton = createAction(archived ? "Restaurer" : "Archiver", () => runMutation(async () => {
    await (archived ? resourceManager.restore(card) : resourceManager.archive(card));
    focusActiveView();
    feedback.textContent = archived ? "Fiche restaurée." : "Fiche archivée.";
  }, "Impossible de modifier l’archive."));
  actions.append(editButton, favoriteButton);
  actions.append(createAction("Classer", () => {
    startEdit(card);
    const placement = document.querySelector("#card-placement");
    placement.closest("details").open = true;
    placement.querySelector("select").focus();
  }));
  if (!archived) actions.append(statusButton);
  actions.append(archiveButton, deleteButton);
  item.append(actions);
  return item;
}

function appendFavicon(container, favicon) {
  if (!isWebLink(favicon)) return;
  const image = document.createElement("img");
  image.className = "resource-favicon";
  image.alt = "";
  image.referrerPolicy = "no-referrer";
  image.loading = "lazy";
  image.addEventListener("error", () => image.remove(), { once: true });
  image.src = favicon;
  container.append(image, " ");
}

function createAction(label, action, className = "") {
  const button = document.createElement("button");
  button.type = "button";
  if (className) button.className = className;
  button.textContent = label;
  button.addEventListener("click", () => {
    if (!saveButton.disabled) return action();
  });
  return button;
}

function clearValidation() {
  titleInput.setCustomValidity("");
  linkInput.setCustomValidity("");
  feedback.textContent = "";
}

function startEdit(card) {
  setFormOpen(true);
  if (editingId === card.id) {
    titleInput.focus();
    return;
  }
  editingId = card.id;
  editSnapshot = card;
  capturedPage = null;
  formTitle.textContent = "Modifier la fiche";
  captureButton.hidden = true;
  aiCaptureButton.hidden = true;
  showCaptureOrganization();
  captureRevision++;
  cancelEditButton.hidden = false;
  for (const field of ["title", "status", "priority", "description", "note", "link"]) {
    form.elements.namedItem(field).value = card[field] || "";
  }
  typeInput.value = resourceType(card.type);
  cardPlacement.value = card;
  clearValidation();
  window.scrollTo({ top: 0, behavior: "smooth" });
  titleInput.focus();
}

function resetForm({ close = false } = {}) {
  editingId = null;
  editSnapshot = null;
  capturedPage = null;
  form.reset();
  cardPlacement.value = popupCaptureDefaults;
  typeInput.value = popupCaptureDefaults.type || "OTHER";
  form.elements.namedItem("status").value = popupCaptureDefaults.status || "INBOX";
  clearValidation();
  formTitle.textContent = "Nouvelle fiche";
  captureButton.hidden = false;
  aiCaptureButton.hidden = false;
  showCaptureOrganization();
  captureRevision++;
  cancelEditButton.hidden = true;
  if (close) setFormOpen(false);
}

async function runMutation(action, errorMessage) {
  saveButton.disabled = true;
  cancelEditButton.disabled = true;
  try {
    await action();
  } catch {
    feedback.textContent = errorMessage;
  } finally {
    saveButton.disabled = false;
    cancelEditButton.disabled = false;
  }
}

function focusActiveView() {
  document.querySelector('[data-view][aria-pressed="true"]').focus();
}

function moveCard(card, status) {
  return runMutation(async () => {
    await resourceManager.update(card.id, { status });
    focusActiveView();
    feedback.textContent = status === "COMPLETED" ? "Fiche marquée comme traitée." : "Fiche remise dans À traiter.";
  }, "Impossible de déplacer la fiche. Réessaie.");
}

function confirmDeletion(card) {
  deletingId = card.id;
  deleteMessage.textContent = `La fiche « ${card.title} » sera supprimée définitivement.`;
  deleteDialog.returnValue = "";
  deleteDialog.showModal();
}

deleteDialog.addEventListener("close", () => {
  const id = deletingId;
  deletingId = null;
  if (!id || deleteDialog.returnValue !== "delete" || saveButton.disabled) return;

  return runMutation(async () => {
    await resourceManager.remove(id);
    cards.delete(id);
    if (editingId === id) resetForm({ close: true });
    renderCards();
    focusActiveView();
    feedback.textContent = "Fiche supprimée.";
  }, "Impossible de supprimer la fiche. Réessaie.");
});

async function loadCards() {
  try {
    await migrateLibraryTags();
    const entries = await chrome.storage.local.get(null);
    popupCatalog = entries[libraryKey] || { collections: [], tags: [] };
    cardPlacement.refresh(popupCatalog);
    popupCaptureDefaults = await captureDefaults();
    if (editingId === null && form.hidden) resetForm();
    pauseCapture.checked = entries[capturePausedKey] === true;
    pauseCapture.disabled = false;
    updateCaptureButton();
    for (const [key, card] of Object.entries(entries)) {
      if (key.startsWith(cardKeyPrefix)) cards.set(card.id, readResource(card));
    }
    listMessage = "";
    saveButton.disabled = false;
    if (cards.size === 0) setFormOpen(true);
  } catch {
    listMessage = "Impossible de charger les fiches. Rouvre le popup pour réessayer.";
  }
  renderCards();
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local") return;
  if (changes[preferencesKey]) captureDefaults().then(defaults => { popupCaptureDefaults = defaults; }).catch(console.error);
  if (changes[libraryKey]) {
    popupCatalog = changes[libraryKey].newValue || { collections: [], tags: [] };
    cardPlacement.refresh(popupCatalog);
    document.dispatchEvent(new Event("catalogchange"));
  }
  if (changes[capturePausedKey]) {
    pauseCapture.checked = changes[capturePausedKey].newValue === true;
    updateCaptureButton();
  }
  let changed = false;
  for (const [key, { newValue }] of Object.entries(changes)) {
    if (!key.startsWith(cardKeyPrefix)) continue;
    const id = key.slice(cardKeyPrefix.length);
    if (newValue) {
      cards.set(id, readResource(newValue));
    } else {
      cards.delete(id);
    }
    changed = true;
  }
  if (changed) renderCards();
});

form.addEventListener("input", clearValidation);

function updateCaptureButton() {
  captureButton.disabled = captureInProgress || pauseCapture.checked;
  aiCaptureButton.disabled = captureButton.disabled;
  for (const id of ["capture-links", "capture-tabs"]) {
    document.getElementById(id).disabled = pauseCapture.checked;
  }
}

pauseCapture.addEventListener("change", async () => {
  const paused = pauseCapture.checked;
  pauseCapture.disabled = true;
  updateCaptureButton();
  try {
    await chrome.storage.local.set({ [capturePausedKey]: paused });
    feedback.textContent = paused ? "Captures en pause." : "Captures réactivées.";
  } catch {
    pauseCapture.checked = !paused;
    feedback.textContent = "Impossible de modifier la mise en pause. Réessaie.";
  } finally {
    pauseCapture.disabled = false;
    updateCaptureButton();
  }
});

captureButton.addEventListener("click", () => captureForm(false));
aiCaptureButton.addEventListener("click", () => captureForm(true));

function showCaptureOrganization(draft = {}) {
  aiOrganization.querySelector("legend").textContent = draft.local ? "Tags proposés localement" : "Classement proposé par l’IA";
  const list = aiOrganization.querySelector(".tag-options");
  list.replaceChildren();
  aiOrganizationChoices = [];
  const add = (entry, kind, text, checked) => {
    const label = document.createElement("label");
    const check = document.createElement("input");
    check.type = "checkbox";
    check.checked = checked;
    label.append(check, text);
    list.append(label);
    aiOrganizationChoices.push({ ...entry, kind, check });
  };
  if (draft.collection) {
    const entry = draft.collection;
    add(entry, "collection", `${entry.id ? "Collection" : "Créer la collection"} · ${entry.name}`,
      !cardPlacement.value.collectionId);
  }
  for (const tag of draft.tags || []) {
    add(tag, "tag", `${tag.id ? "Tag existant" : "Nouveau tag"} · ${tag.name}`, !draft.local || Boolean(tag.id));
  }
  aiOrganization.hidden = aiOrganizationChoices.length === 0;
}

function capturePlacement() {
  const placement = cardPlacement.value;
  const selected = aiOrganizationChoices.filter(choice => choice.check.checked);
  const tags = selected.filter(choice => choice.kind === "tag");
  const collection = selected.find(choice => choice.kind === "collection");
  const newTagNames = tags.filter(choice => !choice.id).map(choice => choice.name);
  return {
    collectionId: placement.collectionId || collection?.id || null,
    tagIds: [...new Set([...placement.tagIds, ...tags.filter(choice => choice.id).map(choice => choice.id)])],
    ...(newTagNames.length ? { newTagNames } : {}),
    ...(!placement.collectionId && collection && !collection.id ? { newCollectionName: collection.name } : {})
  };
}

async function captureForm(withAI) {
  if (pauseCapture.checked || captureInProgress) return;
  captureInProgress = true;
  updateCaptureButton();
  const revision = captureRevision;
  showCaptureOrganization();
  const stillAvailable = () => revision === captureRevision && !form.hidden && !pauseCapture.checked;
  try {
    const aiPrefs = (await chrome.storage.local.get("ai:settings"))["ai:settings"];
    const page = await captureActivePage(false, aiPrefs?.allowPageContent === true);
    if (!stillAvailable()) return;
    capturedPage = page;
    titleInput.value = page.title;
    linkInput.value = page.link;
    typeInput.value = popupCaptureDefaults.type || suggestType(page.link);
    const description = form.elements.namedItem("description");
    const note = form.elements.namedItem("note");
    const priority = form.elements.namedItem("priority");
    description.value ||= page.description || page.openGraphDescription || "";
    note.value ||= page.note || "";
    const metadata = {
      title: page.title.slice(0, 300), description: (page.description || page.openGraphDescription || "").slice(0, 900),
      domain: getDomain(page.link).slice(0, 160), language: (page.language || "").slice(0, 32), type: typeInput.value
    };
    const localTags = () => showCaptureOrganization({ tags: suggestCaptureTags(popupCatalog, metadata), local: true });
    clearValidation();
    titleInput.focus();
    if (!withAI) {
      localTags();
    } else {
      if (page.privatePage) {
        localTags();
        feedback.textContent = "Page de connexion détectée. Tu peux enregistrer la fiche manuellement.";
        return;
      }
      const fields = { title: titleInput, description, type: typeInput };
      if (!note.value.trim()) fields.note = note;
      if (!priority.value) fields.priority = priority;
      const baseline = Object.fromEntries(Object.entries(fields).map(([key, input]) => [key, input.value]));
      feedback.textContent = "Préremplissage IA en cours…";
      try {
        const message = {
          type: "AI_PREFILL_CAPTURE", requestId: crypto.randomUUID(), metadata
        };
        const result = await chrome.runtime.sendMessage(message).catch(() => undefined);
        if (!stillAvailable() || linkInput.value !== page.link) return;
        if (typeof result?.ok !== "boolean") {
          throw new Error("Le service de l’extension n’a pas répondu. Recharge À traiter dans chrome://extensions, puis rouvre le popup.");
        }
        if (!result.ok) throw new Error(result.error?.message || "Le service IA a signalé une erreur.");
        for (const [key, input] of Object.entries(fields)) {
          if (input.value === baseline[key] && result.data.structuredData[key]) input.value = result.data.structuredData[key];
        }
        description.closest("details").open = true;
        showCaptureOrganization(result.data.structuredData);
        feedback.textContent = "Fiche prête à vérifier. Clique sur Enregistrer pour la conserver.";
      } catch (error) {
        if (stillAvailable() && linkInput.value === page.link) {
          localTags();
          feedback.textContent = `${error.message} Tu peux utiliser les tags proposés localement.`;
        }
      }
    }
  } catch (error) {
    feedback.textContent = error.message;
  } finally {
    captureInProgress = false;
    updateCaptureButton();
  }
}

cancelEditButton.addEventListener("click", () => {
  resetForm({ close: true });
  toggleFormButton.focus();
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (saveButton.disabled) return;

  const fields = new FormData(form);
  const title = fields.get("title").trim();
  const link = fields.get("link").trim();
  if (!title) {
    titleInput.setCustomValidity("Saisis un titre.");
    titleInput.reportValidity();
    return;
  }
  if (link && !isWebLink(link)) {
    linkInput.setCustomValidity("Saisis un lien qui commence par https:// ou http://.");
    linkInput.reportValidity();
    return;
  }

  const existingCard = cards.get(editingId);
  const details = {
    ...capturePlacement(),
    ...(capturedPage?.link === link ? {
      ...capturedPage, originalTitle: capturedPage.title, captureMethod: "page"
    } : {}),
    title,
    type: fields.get("type"),
    status: fields.get("status"),
    priority: fields.get("priority") || null,
    description: fields.get("description").trim(),
    note: fields.get("note").trim(),
    link
  };
  if (details.status === "ARCHIVED" && editSnapshot?.status !== "ARCHIVED") {
    details.previousStatus = existingCard?.status || "INBOX";
  }
  if (editSnapshot && editSnapshot.link !== link) {
    details.favicon = "";
    details.extractedContent = "";
    details.extractedContentPartial = false;
  }
  const changes = editSnapshot ? Object.fromEntries(Object.entries(details).filter(([key, value]) => {
    const previous = key === "type" ? resourceType(editSnapshot.type) : editSnapshot[key];
    if (key === "tagIds") return JSON.stringify(value) !== JSON.stringify(previous || []);
    if (key === "description") return value !== (previous || "");
    return value !== previous;
  })) : details;
  if ((!editSnapshot || Object.hasOwn(changes, "link")) && findDuplicate(cards.values(), link, editingId)) {
    showDuplicateReview(editSnapshot ? { ...changes, title, type: details.type, link } : details, editingId);
    return;
  }

  await runMutation(async () => {
    const resource = editingId ? await resourceManager.update(editingId, changes) : await resourceManager.create(details);
    cards.set(resource.id, resource);
    resetForm({ close: true });
    showView(resourceView(resource.status));
    feedback.textContent = existingCard ? "Modifications enregistrées." : "Fiche enregistrée.";
  }, "Impossible d’enregistrer la fiche. Réessaie.");
});

loadCards();
