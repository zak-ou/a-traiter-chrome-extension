const panelSearch = document.getElementById("search");
const panelResources = document.getElementById("resources");
const panelStatus = document.getElementById("status");
const captureButton = document.getElementById("capture");
const captureStatus = document.getElementById("capture-status");
const classifyButton = document.getElementById("classify");
const selectionCount = document.getElementById("selection-count");
const selectionActions = document.getElementById("selection-actions");
const toggleFolders = document.getElementById("toggle-folders");
const openFolders = new Set();
const panelSelection = new Set();
let panelState;
let panelIndex;
let capturePaused;
let capturing = false;
let panelRevision = 0;

function panelElement(tag, className, text = "") {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

function resourceList(cards, showPath = false) {
  const list = panelElement("ul", "links");
  for (const card of cards) {
    const row = panelElement("li", "resource-row");
    const title = card.title || card.link || "Ressource sans titre";
    const selection = panelElement("label", "resource-selection");
    const check = panelElement("input", "resource-check");
    check.type = "checkbox";
    check.checked = panelSelection.has(card.id);
    check.setAttribute("aria-label", "Sélectionner " + title);
    check.addEventListener("change", () => {
      if (check.checked) panelSelection.add(card.id);
      else panelSelection.delete(card.id);
      updatePanelSelection();
    });
    const link = panelElement("a", "resource");
    link.append(panelElement("span", "resource-title", title));
    link.title = title;
    link.href = isWebLink(card.link) ? card.link
      : "library.html#" + new URLSearchParams({resource: card.id});
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    if (showPath) {
      const path = pathTo(panelState.collections, card.collectionId).map(item => item.name).join(" / ");
      link.append(panelElement("span", "location", path || "Sans collection"));
    } else {
      const domain = getDomain(card.link);
      if (domain) link.append(panelElement("span", "resource-domain", domain));
    }
    selection.append(check);
    row.append(selection, link);
    list.append(row);
  }
  return list;
}

function updatePanelSelection() {
  const count = panelSelection.size;
  classifyButton.disabled = count === 0;
  selectionActions.hidden = count === 0;
  selectionCount.textContent = count ? `${count} sélectionnée${count > 1 ? "s" : ""}` : "";
}

document.getElementById("clear-selection").addEventListener("click", () => {
  panelSelection.clear();
  for (const check of panelResources.querySelectorAll(".resource-check")) check.checked = false;
  updatePanelSelection();
  panelSearch.focus();
});

function updateFolderToggle() {
  const folders = [...panelResources.querySelectorAll(".folder")];
  toggleFolders.hidden = !folders.length;
  toggleFolders.textContent = folders.every(folder => folder.open) ? "Tout replier" : "Tout déplier";
}

toggleFolders.addEventListener("click", () => {
  const folders = [...panelResources.querySelectorAll(".folder")];
  const expand = folders.some(folder => !folder.open);
  for (const folder of folders) folder.open = expand;
  updateFolderToggle();
});

classifyButton.addEventListener("click", async () => {
  const params = new URLSearchParams();
  for (const id of panelSelection) params.append("classify", id);
  try {
    await chrome.tabs.create({url: "library.html#" + params});
  } catch {
    captureStatus.hidden = false;
    captureStatus.textContent = "Impossible d’ouvrir l’aperçu du classement.";
  }
});

function folderRow({id, name, children}, grouped) {
  const cards = grouped.get(id) || [];
  const folder = panelElement("details", "folder");
  const summary = panelElement("summary", "");
  const icon = panelElement("span", "folder-icon");
  icon.setAttribute("aria-hidden", "true");
  const nested = children.map(child => folderRow(child, grouped));
  const count = cards.length + nested.reduce((total, child) => total + child.count, 0);
  summary.append(icon, panelElement("span", "folder-name", name), panelElement("span", "count", `(${count})`));
  const contents = panelElement("div", "folder-content");
  for (const child of nested) contents.append(child.folder);
  if (cards.length) contents.append(resourceList(cards));
  if (!nested.length && !cards.length) contents.append(panelElement("p", "empty", "Dossier vide"));
  folder.append(summary, contents);
  folder.open = openFolders.has(id);
  folder.addEventListener("toggle", () => {
    if (!folder.isConnected) return;
    if (folder.open) openFolders.add(id);
    else openFolders.delete(id);
    updateFolderToggle();
  });
  return {folder, count};
}

function renderPanel() {
  if (!panelState) return;
  const query = panelSearch.value.trim();
  const matches = searchResources(query, {state: panelState, index: panelIndex}).map(({card}) => card);
  if (query) {
    panelStatus.textContent = matches.length
      ? `${matches.length} résultat${matches.length === 1 ? "" : "s"}` : "Aucune ressource trouvée.";
    panelResources.replaceChildren(resourceList(matches, true));
    updateFolderToggle();
    return;
  }
  const tree = collectionTree(panelState.collections);
  const grouped = new Map();
  const ids = new Set(panelState.collections.map(item => item.id));
  for (const card of matches) {
    const id = ids.has(card.collectionId) ? card.collectionId : null;
    if (!grouped.has(id)) grouped.set(id, []);
    grouped.get(id).push(card);
  }
  if (grouped.has(null)) tree.push({id: null, name: "Sans collection", children: []});
  panelStatus.textContent = matches.length
    ? `${matches.length} ressource${matches.length === 1 ? "" : "s"}` : "Aucune ressource enregistrée.";
  panelResources.replaceChildren(...tree.map(item => folderRow(item, grouped).folder));
  updateFolderToggle();
}

function updateCaptureButton() {
  captureButton.disabled = capturing || capturePaused !== false;
  captureButton.title = capturePaused ? "La capture est en pause." : "";
}

async function refreshPanel() {
  const revision = ++panelRevision;
  try {
    const entries = await chrome.storage.local.get(null);
    const state = await readLibrary(entries);
    if (revision !== panelRevision) return;
    panelState = state;
    const ids = new Set(state.resources.map(card => card.id));
    for (const id of panelSelection) if (!ids.has(id)) panelSelection.delete(id);
    updatePanelSelection();
    panelIndex = buildSearchIndex(state);
    capturePaused = entries[capturePausedKey] === true;
    updateCaptureButton();
    renderPanel();
  } catch (error) {
    if (revision === panelRevision) panelStatus.textContent = "Impossible de charger les ressources.";
    console.error(error);
  }
}

captureButton.addEventListener("click", async () => {
  capturing = true;
  updateCaptureButton();
  captureStatus.hidden = false;
  captureStatus.textContent = "Enregistrement…";
  try {
    const pageMetadata = await captureActivePage(false, true);
    const response = await chrome.runtime.sendMessage({type: "CAPTURE_LINKS",
      links: [{url: pageMetadata.link, source: "ACTIVE_TAB", pageMetadata}]});
    const result = response?.items?.[0];
    if (!response?.ok || !result || result.error) {
      throw new Error(result?.error || response?.error || "Impossible d’enregistrer l’onglet.");
    }
    captureStatus.textContent = result.duplicate ? "Cette ressource existe déjà." : "Onglet ajouté.";
  } catch (error) {
    captureStatus.textContent = error.message;
  } finally {
    capturing = false;
    updateCaptureButton();
  }
});

panelSearch.addEventListener("input", renderPanel);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && Object.keys(changes).some(key =>
    key === libraryKey || key === capturePausedKey || key.startsWith(cardKeyPrefix))) refreshPanel();
});
refreshPanel();
