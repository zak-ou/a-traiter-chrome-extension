const batchDialog = document.querySelector("#batch-dialog");
const batchMessage = document.querySelector("#batch-message");
const batchPreview = document.querySelector("#batch-preview");
const batchList = document.querySelector("#batch-list");
const batchSearch = document.querySelector("#batch-search");
const batchAll = document.querySelector("#batch-all");
const batchSave = document.querySelector("#batch-save");
const batchCancel = document.querySelector("#batch-cancel");
const batchImport = document.querySelector("#import-form");
const batchPlacement = placementControls(document.querySelector("#batch-placement"));
document.addEventListener("catalogchange", () => {
  batchPlacement.refresh(popupCatalog);
  for (const row of batchRows) row.tags?.refresh(popupCatalog.tags);
});
let batchRows = [];
let batchSource = {};
let batchEditingId = null;
let singleReview = false;
let batchSaving = false;
let reviewRevision = 0;

function beginReview({ importing = false } = {}) {
  reviewRevision++;
  batchRows = [];
  batchPlacement.refresh(popupCatalog);
  batchPlacement.value = popupCaptureDefaults;
  document.querySelector("#batch-organization").hidden = false;
  batchSource = {};
  batchEditingId = null;
  singleReview = false;
  batchMessage.textContent = importing ? "" : "Chargement…";
  batchList.replaceChildren();
  batchSearch.value = "";
  batchPreview.hidden = true;
  batchImport.hidden = !importing;
  batchImport.reset();
  batchSave.disabled = true;
  batchDialog.showModal();
  if (importing) document.querySelector("#import-urls").focus();
}

function presentBatch(result, source) {
  batchSource = source;
  batchRows = result.candidates.map(candidate => ({
    candidate: !singleReview && popupCaptureDefaults.type ? { ...candidate, type: popupCaptureDefaults.type } : candidate,
    selected: false,
    mode: "",
    duplicate: findDuplicate(cards.values(), candidate.link, batchEditingId)
  }));
  const notices = [];
  if (!batchRows.length) notices.push("Aucun lien valide à prévisualiser.");
  if (result.invalid) {
    const lines = result.invalidLines?.slice(0, 10).join(", ");
    const suffix = result.invalidLines?.length > 10 ? "…" : "";
    notices.push(lines ? `URL invalides aux lignes ${lines}${suffix}.` : `${result.invalid} URL invalide(s) ignorée(s).`);
  }
  if (result.repeated) notices.push(`${result.repeated} lien(s) répété(s) dans la source.`);
  batchMessage.textContent = notices.join(" ");
  batchPreview.hidden = !batchRows.length;
  batchList.replaceChildren(...batchRows.map(createBatchRow));
  updateBatchSelection();
}

function showDuplicateReview(candidate, id) {
  beginReview();
  singleReview = true;
  document.querySelector("#batch-organization").hidden = true;
  batchEditingId = id;
  presentBatch({ candidates: [candidate] }, { captureMethod: candidate.captureMethod || "manual" });
}

function createBatchRow(row, index) {
  const item = document.createElement("li");
  row.element = item;
  const label = document.createElement("label");
  const check = document.createElement("input");
  check.type = "checkbox";
  row.check = check;
  check.addEventListener("change", () => {
    row.selected = check.checked;
    updateBatchSelection();
  });
  label.append(check, " ");
  appendFavicon(label, row.candidate.favicon);
  const name = document.createTextNode(row.candidate.title);
  label.append(name);
  const url = document.createElement("p");
  url.className = "resource-meta";
  url.textContent = [getDomain(row.candidate.link), row.candidate.link].filter(Boolean).join(" · ");
  const title = document.createElement("input");
  title.type = "text";
  title.value = row.candidate.title;
  title.setAttribute("aria-label", `Titre de la ressource ${index + 1}`);
  title.addEventListener("input", () => {
    row.candidate.title = title.value;
    name.textContent = title.value || `Ressource ${index + 1}`;
    updateBatchSelection();
  });
  const type = document.createElement("select");
  type.setAttribute("aria-label", `Type de la ressource ${index + 1}`);
  populateTypes(type);
  type.value = resourceType(row.candidate.type);
  type.addEventListener("change", () => { row.candidate.type = type.value; });
  item.append(label, url, title, type);
  if (!singleReview) {
    const tags = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = "Tags de cette ressource";
    tags.append(summary);
    const previousTags = row.tags?.value || [];
    row.tags = tagPicker(tags);
    row.tags.refresh(popupCatalog.tags);
    row.tags.value = previousTags;
    item.append(tags);
  }
  if (row.duplicate) addDuplicateChoice(row);
  return item;
}

function addDuplicateChoice(row) {
  const select = document.createElement("select");
  select.setAttribute("aria-label", "Action pour le doublon");
  select.add(new Option("Ignorer le doublon", ""));
  if (!batchEditingId) select.add(new Option("Mettre à jour le titre et le type existants", "update"));
  select.add(new Option("Confirmer un enregistrement séparé", "separate"));
  select.addEventListener("change", () => {
    row.mode = select.value;
    row.selected = Boolean(row.mode);
    updateBatchSelection();
  });
  const open = document.createElement("button");
  open.type = "button";
  open.textContent = "Ouvrir la fiche existante";
  open.addEventListener("click", () => {
    batchDialog.close();
    showView(resourceView(row.duplicate.status));
    startEdit(row.duplicate);
  });
  row.element.append(select, open);
}

function updateBatchSelection() {
  const query = normalizeSearch(batchSearch.value.trim());
  const selectable = [];
  for (const row of batchRows) {
    row.element.hidden = !normalizeSearch(`${row.candidate.title} ${row.candidate.link}`).includes(query);
    const blocked = Boolean(row.duplicate && !row.mode);
    row.check.disabled = blocked;
    row.check.checked = row.selected && !blocked;
    if (!row.element.hidden && !blocked) selectable.push(row);
  }
  const selected = batchRows.filter(row => row.check.checked);
  const allVisible = selectable.filter(row => row.selected).length;
  batchAll.disabled = !selectable.length;
  batchAll.checked = selectable.length > 0 && allVisible === selectable.length;
  batchAll.indeterminate = allVisible > 0 && !batchAll.checked;
  batchCountLabel(selected.length);
  batchSave.disabled = !selected.length || selected.some(row => !row.candidate.title.trim());
}

function batchCountLabel(count) {
  document.querySelector("#batch-count").textContent = `${count} sur ${batchRows.length} sélectionnée(s)`;
}

batchSearch.addEventListener("input", updateBatchSelection);
batchAll.addEventListener("change", () => {
  for (const row of batchRows) {
    if (!row.element.hidden && !row.check.disabled) row.selected = batchAll.checked;
  }
  updateBatchSelection();
});
batchCancel.addEventListener("click", () => batchDialog.close());
batchDialog.addEventListener("cancel", event => {
  if (batchSaving) event.preventDefault();
});
batchDialog.addEventListener("close", () => { reviewRevision++; });

batchImport.addEventListener("submit", event => {
  event.preventDefault();
  presentBatch(parseImportedUrls(document.querySelector("#import-urls").value), { captureMethod: "import" });
});
document.querySelector("#import-links").addEventListener("click", () => beginReview({ importing: true }));

document.querySelector("#capture-links").addEventListener("click", async () => {
  beginReview();
  const revision = reviewRevision;
  try {
    const page = await captureActivePage(true);
    if (revision !== reviewRevision || !batchDialog.open) return;
    presentBatch(prepareCandidates(page.links), {
      sourcePageUrl: page.link, sourcePageTitle: page.title, captureMethod: "page_links"
    });
  } catch (error) {
    if (revision === reviewRevision) batchMessage.textContent = error.message;
  }
});

document.querySelector("#capture-tabs").addEventListener("click", async () => {
  beginReview();
  const revision = reviewRevision;
  try {
    if (!await chrome.permissions.request({ permissions: ["tabs"] })) {
      if (revision === reviewRevision) batchMessage.textContent = "Accès aux onglets refusé.";
      return;
    }
    const tabs = await chrome.tabs.query({});
    if (revision !== reviewRevision || !batchDialog.open) return;
    presentBatch(prepareCandidates(tabs.filter(tab => isWebLink(tab.url)).map(tab => ({
      title: tab.title, link: tab.url, favicon: tab.favIconUrl
    }))), { captureMethod: "tabs" });
  } catch {
    if (revision === reviewRevision) batchMessage.textContent = "Impossible de lire les onglets ouverts.";
  }
});

batchSave.addEventListener("click", async () => {
  const selected = batchRows.filter(row => row.check.checked);
  if (batchSaving || !selected.length || selected.some(row => !row.candidate.title.trim())) return;
  if (pauseCapture.checked && ["page_links", "tabs"].includes(batchSource.captureMethod)) {
    batchMessage.textContent = "Les captures sont en pause.";
    return;
  }
  batchSaving = true;
  batchSave.disabled = true;
  batchCancel.disabled = true;
  try {
    const stored = Object.entries(await chrome.storage.local.get(null))
      .filter(([key]) => key.startsWith(cardKeyPrefix)).map(([, value]) => readResource(value));
    for (const row of selected) {
      const duplicate = findDuplicate(stored, row.candidate.link, batchEditingId);
      if (duplicate && duplicate.id !== row.duplicate?.id) {
        row.duplicate = duplicate;
        row.selected = false;
        row.mode = "";
        row.element.replaceWith(createBatchRow(row, batchRows.indexOf(row)));
        batchMessage.textContent = "Un doublon est apparu. Vérifie la sélection avant d’enregistrer.";
        return;
      }
    }
    if (batchEditingId) {
      const candidate = selected[0].candidate;
      await resourceManager.update(batchEditingId, { ...candidate, title: candidate.title.trim() });
    } else {
      await resourceManager.saveBatch(selected.map(row => ({
        candidate: {
          ...row.candidate, title: row.candidate.title.trim(),
          ...(singleReview ? {} : {
            collectionId: batchPlacement.value.collectionId,
            status: popupCaptureDefaults.status,
            tagIds: [...new Set([...batchPlacement.value.tagIds, ...row.tags.value])]
          })
        },
        updateId: row.mode === "update" ? row.duplicate.id : null
      })), batchSource);
    }
    if (singleReview) resetForm({ close: true });
    batchDialog.close();
    showView(resourceView(selected[0].candidate.status));
    feedback.textContent = `${selected.length} ressource(s) enregistrée(s).`;
  } catch {
    batchMessage.textContent = "Impossible d’enregistrer la sélection. Réessaie.";
  } finally {
    batchSaving = false;
    batchCancel.disabled = false;
    updateBatchSelection();
  }
});
