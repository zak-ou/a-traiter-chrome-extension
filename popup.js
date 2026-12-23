const get = id => document.getElementById(id);
const feedback = get("feedback");
const importDialog = get("import");
let openTabs = [];
let excluded = new Set();
let busy = false;

function action(parent, label, callback) {
  const button = document.createElement("button");
  button.textContent = label;
  button.onclick = () => Promise.resolve().then(callback).catch(error => {
    (importDialog.open ? get("import-status") : feedback).textContent = error.message;
  });
  parent.append(button);
  return button;
}

async function openLibrary(id, mode = "view") {
  const base = chrome.runtime.getURL("library.html");
  const url = id ? base + "#" + new URLSearchParams({resource:id, mode}) : base;
  const context = (await chrome.runtime.getContexts({contextTypes:["TAB"]})).find(tab => tab.documentUrl?.split("#")[0] === base);
  if (context?.tabId >= 0 && context.documentUrl?.split("#")[0] === base) {
    await chrome.tabs.update(context.tabId, {active:true, ...(id ? {url} : {})});
    if (context.windowId >= 0) await chrome.windows.update(context.windowId, {focused:true});
  } else await chrome.tabs.create({url});
}

async function submit(links) {
  if (busy) return false;
  busy = true;
  feedback.textContent = "Enregistrement…";
  try {
    const result = await chrome.runtime.sendMessage({type:"CAPTURE_LINKS", links});
    if (!result?.ok) throw Error(result?.error || "Enregistrement impossible.");
    const saved = result.items.filter(item => !item.error && !item.duplicate);
    const duplicates = result.items.filter(item => item.duplicate);
    const errors = result.items.filter(item => item.error);
    feedback.textContent = [
      saved.length && saved.length + " lien(s) enregistré(s)",
      duplicates.length && duplicates.length + " déjà enregistré(s)",
      errors.length && errors.length + " échec(s) · " + errors[0].error
    ].filter(Boolean).join(" · ");
    const panel = get("duplicates");
    panel.replaceChildren();
    for (const [i, item] of result.items.entries()) {
      if (!item.duplicate) continue;
      const row = document.createElement("p");
      panel.append(row);
      action(row, "Voir le lien existant", () => openLibrary(item.id));
      action(row, "Actualiser", async () => {
        let metadata = links[i].pageMetadata;
        if (links[i].source === "ACTIVE_TAB") {
          const page = await captureActivePage(false);
          if (comparableUrl(page.link) === comparableUrl(item.url)) metadata = page;
        }
        const reply = await chrome.runtime.sendMessage({type:"CAPTURE_LINKS", links:[
          {...links[i], url:item.url, pageMetadata:metadata, refresh:true}
        ]});
        feedback.textContent = reply?.items?.[0]?.refreshed ? "Métadonnées actualisées." : "Aucune métadonnée accessible.";
      });
      action(row, "Ignorer", () => row.remove());
    }
    return result.items.some(item => !item.error);
  } finally { busy = false; }
}

function importCandidates() {
  const entries = get("urls").value.split(/\r?\n/).map(url => ({link:url.trim()})).filter(x => x.link);
  const candidates = new Map();
  let invalid = 0;
  let repeated = 0;
  for (const entry of [...entries, ...openTabs]) {
    const key = comparableUrl(entry.link);
    if (!key || new URL(key).username || new URL(key).password) { invalid++; continue; }
    if (excluded.has(key)) continue;
    if (candidates.has(key)) repeated++;
    candidates.set(key, entry);
  }
  return {candidates, invalid, repeated};
}
function drawImport() {
  const {candidates, invalid, repeated} = importCandidates();
  get("import-status").textContent = candidates.size + " lien(s) · " + invalid + " invalide(s) · " + repeated + " doublon(s)";
  const container = get("candidates");
  container.replaceChildren();
  for (const [key, entry] of candidates) {
    const row = document.createElement("li");
    const text = document.createElement("span");
    text.textContent = entry.link;
    row.append(text);
    const remove = action(row, "Retirer", () => { excluded.add(key); drawImport(); });
    remove.setAttribute("aria-label", "Retirer " + entry.link);
    container.append(row);
  }
  get("save-links").disabled = !candidates.size || candidates.size > 200;
}

const recentLinks = createRecentLinks();
const popupPreferences = {};
let popupReady = false;
let renderRevision = 0;
const pendingPopupChanges = new Map();
let redrawTimer;

async function drawRecent() {
  const version = ++renderRevision;
  const cards = recentLinks.latest();
  const entries = cards.length ? await chrome.storage.local.get(cards.map(card => analysisPrefix + card.id)) : {};
  if (version !== renderRevision) return;
  const list = get("recent");
  const opened = list.querySelector("details[open]")?.dataset.id;
  list.replaceChildren();
  for (const card of cards) {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = card.link;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    const icon = document.createElement("span");
    icon.className = "favicon";
    icon.textContent = "↗";
    icon.setAttribute("aria-hidden", "true");
    const favicon = resourceFavicon(card);
    if (favicon) {
      const image = document.createElement("img");
      image.className = "favicon";
      image.alt = "";
      image.referrerPolicy = "no-referrer";
      image.onerror = () => image.replaceWith(icon);
      image.src = favicon;
      item.append(image);
    } else item.append(icon);
    const title = document.createElement("strong");
    title.className = "link-title";
    title.textContent = card.title;
    const meta = document.createElement("small");
    const record = entries[analysisPrefix + card.id];
    const state = ({PROCESSING:"Analyse IA…", PENDING:"Analyse IA…", FAILED:"Analyse impossible",
      CANCELLED:"Analyse annulée", COMPLETED:record?.result?.analysis?.analysisBasis === "METADATA_ONLY" ?
        "Analyse partielle" : "Informations disponibles"})[record?.run?.status];
    meta.textContent = [getDomain(card.link), new Date(card.createdAt).toLocaleDateString(), state].filter(Boolean).join(" · ");
    link.append(title, meta);
    const menu = document.createElement("details");
    menu.dataset.id = card.id;
    menu.open = opened === card.id;
    const summary = document.createElement("summary");
    summary.textContent = "⋯";
    summary.setAttribute("aria-label", "Actions pour " + card.title);
    menu.append(summary);
    action(menu, "Modifier", () => openLibrary(card.id, "edit"));
    action(menu, card.favorite ? "Retirer des favoris" : "Ajouter aux favoris",
      () => resourceManager.update(card.id, {favorite:!card.favorite}));
    action(menu, "Déplacer", () => openLibrary(card.id, "placement"));
    action(menu, "Archiver", () => resourceManager.archive(card));
    action(menu, "Supprimer", () => {
      if (confirm("Supprimer « " + card.title + " » ?")) return resourceManager.remove(card.id);
    });
    item.append(link, menu);
    list.append(item);
  }
  if (!list.childElementCount) list.textContent = "Aucun lien récent.";
  const theme = popupPreferences[preferencesKey]?.theme;
  document.documentElement.dataset.theme = theme && theme !== "system" ? theme :
    matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  get("pause").checked = Boolean(popupPreferences[capturePausedKey]);
  get("save-page").disabled = get("add-links").disabled = get("pause").checked;
}

get("save-page").onclick = async () => {
  get("save-page").disabled = true;
  try {
    feedback.textContent = "Enregistrement…";
    const pageMetadata = await captureActivePage(false, true);
    await submit([{url:pageMetadata.link, source:"ACTIVE_TAB", pageMetadata}]);
  } catch (error) { feedback.textContent = error.message; }
  finally { get("save-page").disabled = get("pause").checked; }
};
get("add-links").onclick = () => {drawImport(); importDialog.showModal(); get("urls").focus();};
get("cancel-import").onclick = () => importDialog.close();
get("urls").oninput = drawImport;
get("tabs").onclick = async () => {
  try {
    if (!await chrome.permissions.request({permissions:["tabs"]})) {
      get("import-status").textContent = "Accès aux onglets refusé.";
      return;
    }
    openTabs = (await chrome.tabs.query({})).filter(tab => isWebLink(tab.url))
      .map(tab => ({link:tab.url, title:tab.title, favicon:tab.favIconUrl, tab:true}));
    for (const tab of openTabs) excluded.delete(comparableUrl(tab.link));
    drawImport();
  } catch (error) { get("import-status").textContent = error.message; }
};
get("save-links").onclick = async () => {
  const {candidates, invalid} = importCandidates();
  if (invalid) get("import-status").textContent = invalid + " URL invalides seront ignorées.";
  get("save-links").disabled = true;
  try {
    const entries = [...candidates.values()];
    if (await submit(entries.map(entry => ({url:entry.link,
      source:entry.tab ? "OPEN_TABS" : entries.length > 1 ? "MULTIPLE_URLS" : "PASTED_URL",
      pageMetadata:{title:entry.title, favicon:entry.favicon}
    })))) {
      get("urls").value = "";
      openTabs = [];
      excluded.clear();
      importDialog.close();
      if (invalid) feedback.textContent += " · " + invalid + " URL invalide(s) ignorée(s)";
    } else get("import-status").textContent = feedback.textContent;
  } catch (error) { get("import-status").textContent = error.message; }
  finally { get("save-links").disabled = false; }
};
get("library").onclick = () => openLibrary().catch(error => {feedback.textContent = error.message;});
const sidePanelButton = get("open-side-panel");
chrome.windows.getCurrent().then(({id}) => {
  sidePanelButton.disabled = false;
  sidePanelButton.onclick = () => {
    chrome.sidePanel.open({windowId: id}).catch(error => {
      feedback.textContent = "Impossible d’ouvrir Mes ressources : " + error.message;
    });
  };
}).catch(error => {
  feedback.textContent = "Panneau latéral indisponible : " + error.message;
});
get("pause").onchange = () => chrome.storage.local.set({[capturePausedKey]:get("pause").checked});
function scheduleRecentRender() {
  clearTimeout(redrawTimer);
  redrawTimer = setTimeout(() => drawRecent().catch(error => {feedback.textContent = error.message;}), 25);
}

function applyPopupChange(key, value) {
  if (key === preferencesKey || key === capturePausedKey) {
    popupPreferences[key] = value;
    return true;
  }
  if (key.startsWith(analysisPrefix)) return recentLinks.latest().some(card => analysisPrefix + card.id === key);
  return recentLinks.apply(key, value);
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area && area !== "local") return;
  let changed = false;
  for (const [key, change] of Object.entries(changes || {})) {
    if (!popupReady) pendingPopupChanges.set(key, change.newValue);
    else if (applyPopupChange(key, change.newValue)) changed = true;
  }
  if (changed) scheduleRecentRender();
});
readRecentLinkEntries(chrome.storage.local).then(entries => {
  for (const [key,value] of Object.entries(entries)) applyPopupChange(key,value);
  for (const [key,value] of pendingPopupChanges) applyPopupChange(key,value);
  pendingPopupChanges.clear();
  popupReady = true;
  return drawRecent();
}).catch(error => {feedback.textContent = error.message;});

