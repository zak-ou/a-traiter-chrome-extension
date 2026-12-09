const preferencesKey = "library:preferences";
const savedViewsKey = "library:saved-views";
const defaultPreferences = {
  theme: "system", density: "comfortable", layout: "list", home: "overview",
  sortField: "relevance", sortDirection: "desc", captureType: "", captureStatus: "INBOX", captureCollection: null
};

async function readPreferences() {
  const stored = await chrome.storage.local.get(preferencesKey);
  return { ...defaultPreferences, ...stored[preferencesKey] };
}

function savePreferences(changes) {
  return serializeResourceWrite(async () => {
    const preferences = { ...await readPreferences(), ...changes };
    await chrome.storage.local.set({ [preferencesKey]: preferences });
    return preferences;
  });
}

async function captureDefaults() {
  const prefs = await readPreferences();
  const catalog = (await chrome.storage.local.get(libraryKey))[libraryKey];
  const collectionId = catalog?.collections?.some(item => item.id === prefs.captureCollection)
    ? prefs.captureCollection : null;
  return {
    ...(prefs.captureType ? { type: resourceType(prefs.captureType) } : {}),
    status: Object.hasOwn(resourceStatuses, prefs.captureStatus) ? prefs.captureStatus : "INBOX", collectionId
  };
}

async function readSavedViews() {
  return (await chrome.storage.local.get(savedViewsKey))[savedViewsKey] || [];
}

function writeSavedView(view, remove = false) {
  return serializeResourceWrite(async () => {
    const views = (await readSavedViews()).filter(item => item.id !== view.id);
    if (!remove) {
      const name = view.name.trim();
      if (!name) throw new Error("Saisis un nom pour cette vue.");
      if (views.some(item => normalizeSearch(item.name) === normalizeSearch(name))) throw new Error("Ce nom est déjà utilisé.");
      views.push({ ...view, name });
    }
    await chrome.storage.local.set({ [savedViewsKey]: views });
  });
}

function applyAppearance(preferences) {
  const system = matchMedia("(prefers-color-scheme: dark)");
  document.documentElement.dataset.theme = preferences.theme === "system" ? (system.matches ? "dark" : "light") : preferences.theme;
  document.documentElement.dataset.density = preferences.density;
}

if (typeof matchMedia === "function" && typeof document !== "undefined") {
  readPreferences().then(applyAppearance).catch(console.error);
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => readPreferences().then(applyAppearance).catch(console.error));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[preferencesKey]) {
      applyAppearance({ ...defaultPreferences, ...changes[preferencesKey].newValue });
    }
  });
}
