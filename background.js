importScripts("card-storage.js", "resource-manager.js", "library-store.js", "preferences.js");
importScripts("ai/provider.js", "ai/settings.js", "ai/prompts.js", "ai/service.js");
importScripts("search-engine.js", "ai/analysis.js");

importScripts("ai-agent/registry.js", "ai-assistant/stream.js");
importScripts("metadata-extractor.js", "link-capture.js");

const linkMenuId = "save-link";
const pageMenuId = "save-page";
const selectionMenuId = "save-selection";
let badgeRevision = 0;
let badgeTimer;
const restrictLibraryStorage = () => chrome.storage.local.setAccessLevel({accessLevel:"TRUSTED_CONTEXTS"})
  .catch(() => console.error("Protection du stockage local indisponible."));
restrictLibraryStorage();

chrome.action.onClicked.addListener(tab => {
  chrome.sidePanel.open({windowId: tab.windowId})
    .catch(error => console.error("Impossible d’ouvrir le panneau latéral.", error));
});

function updateSelectionMenu(paused) {
  for (const id of [selectionMenuId, linkMenuId, pageMenuId]) chrome.contextMenus.update(id, { visible: !paused }, () => {
    if (chrome.runtime.lastError) {
      console.error("Impossible de mettre à jour le menu de capture.", chrome.runtime.lastError.message);
    }
  });
}

async function updateBadge() {
  const revision = ++badgeRevision;
  try {
    const entries = await chrome.storage.local.get(null);
    if (revision !== badgeRevision) return;

    let pendingCount = 0;
    for (const [key, card] of Object.entries(entries)) {
      if (key.startsWith(cardKeyPrefix) && card && resourceView(readResource(card).status) === "pending") {
        pendingCount++;
      }
    }

    const text = pendingCount === 0 ? "" : pendingCount > 99 ? "99+" : String(pendingCount);
    await chrome.action.setBadgeBackgroundColor({ color: "#1f883d" });
    await chrome.action.setBadgeTextColor({ color: "#ffffff" });
    await chrome.action.setBadgeText({ text });
    await chrome.action.setTitle({
      title: pendingCount > 0 ? `À traiter (${pendingCount} en attente)` : "À traiter"
    });
  } catch (error) {
    console.error("Impossible de mettre à jour le badge.", error);
  }
}

async function saveSelectionCard({ title, note, link }) {
  await captureLink({url:link, source:"SELECTION", pageMetadata:{title}, note});
  return true;
}

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({id: linkMenuId, title: "Enregistrer le lien dans À traiter", contexts: ["link"],
    targetUrlPatterns: ["http://*/*", "https://*/*"], visible: false});
  chrome.contextMenus.create({id: pageMenuId, title: "Enregistrer cette page dans À traiter", contexts: ["page"],
    documentUrlPatterns: ["http://*/*", "https://*/*"], visible: false});
  chrome.contextMenus.create({
    id: selectionMenuId,
    title: "Ajouter à « À traiter »",
    contexts: ["selection"],
    visible: false,
    documentUrlPatterns: ["http://*/*", "https://*/*"]
  }, () => {
    if (chrome.runtime.lastError) {
      console.error("Impossible de créer le menu de capture.", chrome.runtime.lastError.message);
    }
    chrome.storage.local.get(capturePausedKey)
      .then(settings => updateSelectionMenu(settings[capturePausedKey] === true))
      .catch(error => console.error("Impossible de lire la mise en pause.", error));
  });
  updateBadge();
});

chrome.runtime.onStartup.addListener(() => {
  updateBadge();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local") return;
  if (changes[capturePausedKey]) {
    const paused = changes[capturePausedKey].newValue === true;
    updateSelectionMenu(paused);
    chrome.tabs.query({}).then(tabs => Promise.allSettled(tabs.filter(tab => tab.id >= 0)
      .map(tab => chrome.tabs.sendMessage(tab.id,{type:"CAPTURE_PAUSE_CHANGED",paused})))).catch(()=>{});
  }
  if (Object.keys(changes).some(key => key.startsWith(cardKeyPrefix))) {
    clearTimeout(badgeTimer);
    badgeTimer = setTimeout(updateBadge,100);
    queueCapturedAnalyses(changes);
    const added = Object.entries(changes).filter(([key, change]) =>
      key.startsWith(cardKeyPrefix) && !change.oldValue && change.newValue);
    if (added.length) chrome.storage.local.get("org:settings").then(async data => {
      const settings = data["org:settings"];
      if (!settings?.enabled || !settings.afterCapture) return;
      const catalog = (await chrome.storage.local.get(libraryKey))[libraryKey] || {};
      const hints = added.slice(-50).map(([, change]) => {
        const card = readResource(change.newValue);
        return { id: card.id, unclassified: !card.collectionId,
          tags: suggestCaptureTags(catalog, card).map(t => t.id).filter(Boolean) };
      });
      await chrome.storage.local.set({ "org:capture": hints });
    }).catch(() => console.warn("Aperçu de classement indisponible."));
  }
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if ([linkMenuId, pageMenuId].includes(info.menuItemId)) {
    const isLink = info.menuItemId === linkMenuId;
    try {
      await captureLink({url:isLink ? info.linkUrl : info.pageUrl, source:isLink ? "SELECTED_LINK" : "ACTIVE_TAB",
        pageMetadata:isLink ? {} : {title:tab?.title, favicon:tab?.favIconUrl}});
    } catch (error) { console.error(error.message); }
    return;
  }
  if (info.menuItemId !== selectionMenuId) return;

  try {
    await saveSelectionCard({
      title: tab?.title,
      note: info.selectionText,
      link: info.frameUrl || info.pageUrl || tab?.url
    });
  } catch (error) {
    console.error("Impossible d’enregistrer le texte sélectionné.", error);
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (typeof message?.type === "string" && message.type.startsWith("AI_")) {
    runAIMessage(message, sender).then(data => sendResponse({ ok: true, data }),
      error => sendResponse({ ok: false, error: publicAIError(error) }));
    return true;
  }
  if (message?.type === "CAPTURE_LINKS" && sender.id === chrome.runtime.id &&
      (sender.frameId ?? 0) === 0 && ["popup.html", "library.html", "side-panel.html"].some(page => sender.url === chrome.runtime.getURL(page))) {
    if (!Array.isArray(message.links) || message.links.length > 200) {
      sendResponse({ok:false, error:"200 liens maximum par lot."});
      return;
    }
    (async () => {
      const items = [];
      for (const link of message.links) {
        try { items.push(await captureLink(link)); } catch(error) { items.push({error:error.message}); }
      }
      sendResponse({ok:true, items});
    })();
    return true;
  }
  const contentSender = sender.id === chrome.runtime.id && Number.isInteger(sender.tab?.id) && isWebLink(sender.url);
  if (!contentSender) return;
  if (message?.type === "CAPTURE_PAUSE_STATE") {
    chrome.storage.local.get(capturePausedKey).then(data => sendResponse({ok:true,paused:data[capturePausedKey] === true}),
      () => sendResponse({ok:false}));
    return true;
  }
  if (message?.type !== "save-selection" || typeof message.note !== "string" || !message.note.trim()) return;

  saveSelectionCard({
    title: message.title || sender.tab?.title,
    note: message.note,
    link: sender.url
  })
    .then(ok => sendResponse({ ok }))
    .catch(error => {
      console.error("Impossible d’enregistrer le texte sélectionné.", error);
      sendResponse({ ok: false });
    });

  return true;
});

updateBadge();
