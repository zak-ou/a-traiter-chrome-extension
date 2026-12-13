const linkSources = {
  ACTIVE_TAB: "page", SELECTED_LINK: "link", SELECTION: "selection",
  PASTED_URL: "import", OPEN_TABS: "tabs", MULTIPLE_URLS: "import"
};

async function captureLink({url, source, pageMetadata = {}, note = "", refresh = false}) {
  if (!Object.hasOwn(linkSources, source) || typeof url !== "string" || !isWebLink(url.trim())) {
    throw Error("Saisis une URL HTTP ou HTTPS.");
  }
  const link = new URL(url.trim());
  if (link.username || link.password) throw Error("Les URL avec identifiants sont refusées.");
  const text = (value, limit) => typeof value === "string" ? value.trim().slice(0, limit) : "";
  const defaults = await captureDefaults();
  return mutateLibrary((state, affected) => {
    if (state.entries[capturePausedKey]) throw Error("Les captures sont en pause.");
    const existing = findDuplicate(state.resources, link.href);
    const original = {};
    for (const field of ["title", "description", "openGraphTitle", "openGraphDescription", "siteName", "language"]) {
      const value = text(pageMetadata[field], 900);
      if (value) original[field] = value;
    }
    for (const field of ["favicon", "openGraphImage"]) {
      if (isWebLink(pageMetadata[field])) original[field] = pageMetadata[field];
    }
    if (existing) {
      if (refresh && Object.keys(original).length) {
        existing.metadataSources = {...existing.metadataSources, page: {...existing.metadataSources?.page, ...original}};
        for (const key of ["favicon", "openGraphTitle", "openGraphDescription", "openGraphImage", "siteName"]) {
          if (original[key] && !existing.manuallyEditedFields?.includes(key)) existing[key] = original[key];
        }
        existing.metadataStatus = "AVAILABLE";
        affected.add(existing);
      }
      return {id: existing.id, duplicate: true, refreshed: refresh && affected.has(existing), url: existing.link};
    }
    const card = createOrganizedResource(state, affected, {
      ...defaults, ...original, link: link.href, kind: "LINK", canonicalUrl: comparableUrl(link.href),
      title: original.title || original.openGraphTitle || link.href, originalTitle: original.title || "",
      type: defaults.type || suggestType(link.href), captureSource: source, captureMethod: linkSources[source],
      note: text(note, 8000), privatePage: Boolean(pageMetadata.privatePage) || source === "SELECTION",
      extractedContent: text(pageMetadata.extractedContent, 3600),
      extractedContentPartial: Boolean(pageMetadata.extractedContentPartial),
      metadataStatus: original.title ? "AVAILABLE" : "PARTIAL", metadataSources: {page: original},
      manuallyEditedFields: Object.keys(defaults).filter(key => defaults[key])
    });
    return {id: card.id, duplicate: false, url: card.link};
  });
}
