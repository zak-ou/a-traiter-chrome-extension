const resourceTypes = {
  ARTICLE: ["Article", "▤"], DOCUMENTATION: ["Documentation", "▥"],
  VIDEO: ["Vidéo", "▶"], COURSE: ["Cours", "◇"], BOOK: ["Livre", "▣"],
  GOOGLE_DOC: ["Google Docs", "▤"], GOOGLE_SHEET: ["Google Sheets", "▦"],
  PDF: ["PDF", "▧"], GITHUB_REPOSITORY: ["Dépôt GitHub", "⌘"],
  TOOL: ["Outil", "⚙"], WEBSITE: ["Site web", "◎"],
  CERTIFICATION: ["Certification", "✦"], TUTORIAL: ["Tutoriel", "▷"],
  NOTE: ["Note", "✎"], PROJECT_IDEA: ["Idée de projet", "✧"],
  BUG: ["Bug", "⚑"], OTHER: ["Autre", "○"],
  Notion: ["Notion", "◇"], Lien: ["Lien", "↗"], Idée: ["Idée", "✧"]
};
const resourceStatuses = {
  INBOX: "À traiter", TO_READ: "À consulter", IN_PROGRESS: "En cours",
  COMPLETED: "Traité", ARCHIVED: "Archivé"
};
const resourcePriorities = { LOW: "Basse", MEDIUM: "Moyenne", HIGH: "Haute" };

function resourceType(type) {
  const key = { Bug: "BUG", Autre: "OTHER" }[type] || type;
  return Object.hasOwn(resourceTypes, key) ? key : "OTHER";
}

function resourceView(status) {
  if (status === "ARCHIVED") return "archived";
  return status === "COMPLETED" ? "done" : "pending";
}

function normalizeSearch(value) {
  return value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

function filterResources(resources, { view, query = "", type, status, priority, favorite, sort }) {
  const search = normalizeSearch(query.trim());
  return [...resources].filter(card =>
    (!view || resourceView(card.status) === view) &&
    (!type || resourceType(card.type) === type) &&
    (!status || card.status === status) &&
    (!priority || card.priority === priority) &&
    (!favorite || card.favorite) &&
    [card.title, card.description, card.note, card.link, card.domain]
      .some(value => normalizeSearch(value || "").includes(search))
  ).sort((a, b) => {
    if (sort === "title") return a.title.localeCompare(b.title, "fr", { sensitivity: "base" });
    if (sort === "updated") return (b.updatedAt ?? b.createdAt) - (a.updatedAt ?? a.createdAt);
    return b.createdAt - a.createdAt;
  });
}

function comparableUrl(link) {
  if (!isWebLink(link)) return "";
  const url = new URL(link);
  const tracking = /^(utm_.+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid)$/i;
  for (const key of [...url.searchParams.keys()]) {
    if (tracking.test(key)) url.searchParams.delete(key);
  }
  return url.href;
}

function findDuplicate(cards, link, excludedId) {
  const normalized = comparableUrl(link);
  if (!normalized) return undefined;
  const others = [...cards].filter(card => card.id !== excludedId);
  return others.find(card => card.link === link) || others.find(card => comparableUrl(card.link) === normalized);
}

let resourceWriteQueue = Promise.resolve();
function serializeResourceWrite(action) {
  const locks = globalThis.navigator?.locks;
  if (locks) return locks.request("a-traiter-library", action);
  const result = resourceWriteQueue.then(action);
  resourceWriteQueue = result.catch(() => {});
  return result;
}

const resourceManager = {
  async get(id) {
    const key = cardKeyPrefix + id;
    const value = (await chrome.storage.local.get(key))[key];
    return value ? readResource(value) : null;
  },
  create(details) {
    if (details.newTagNames?.length || details.newCollectionName) {
      return mutateLibrary((state, affected) => createOrganizedResource(state, affected, details));
    }
    if (!details.collectionId && !details.tagIds?.length) return writeCard(newCard(details));
    return serializeResourceWrite(async () => {
      await validateResourcePlacement(details);
      return writeCard(newCard(details));
    });
  },
  async update(id, details) {
    return serializeResourceWrite(async () => {
      const current = await this.get(id);
      if (!current) throw new Error("Resource not found");
      if (Object.hasOwn(details, "collectionId") || Object.hasOwn(details, "tagIds")) {
        await validateResourcePlacement(details);
      }
      return writeCard({ ...current, ...details, id, createdAt: current.createdAt,
        manuallyEditedFields: [...new Set([...(current.manuallyEditedFields || []), ...Object.keys(details)])] });
    });
  },
  remove(id) {
    return this.removeMany([id]);
  },
  removeMany(ids) {
    return serializeResourceWrite(() => chrome.storage.local.remove([...new Set(ids)].flatMap(id => [cardKeyPrefix + id, analysisPrefix + id])));
  },
  archive(card) {
    return this.update(card.id, { status: "ARCHIVED", previousStatus: card.status });
  },
  restore(card) {
    return this.update(card.id, { status: card.previousStatus || "INBOX", previousStatus: null });
  },
  async recordAccess(id) {
    return serializeResourceWrite(async () => {
      const card = await this.get(id);
      if (card) await chrome.storage.local.set({ [cardKeyPrefix + id]: { ...card, lastViewedAt: Date.now() } });
    });
  },
  async saveBatch(rows, provenance) {
    if (rows.some(row => !row.updateId && (row.candidate.newTagNames?.length || row.candidate.newCollectionName))) {
      return mutateLibrary((state, affected) => {
        const captureBatchId = crypto.randomUUID();
        return rows.map(({ candidate, updateId }) => {
          if (!updateId) return createOrganizedResource(state, affected, { ...candidate, ...provenance, captureBatchId });
          const current = requireItem(state.resources, updateId);
          const card = { ...current, title: candidate.title, type: candidate.type };
          affected.add(card);
          return card;
        });
      });
    }
    return serializeResourceWrite(async () => {
      const captureBatchId = crypto.randomUUID();
      const records = [];
      for (const { candidate, updateId } of rows) {
        const current = updateId ? await this.get(updateId) : null;
        if (updateId && !current) throw new Error("Resource not found");
        const details = { ...candidate, ...provenance, captureBatchId };
        if (!current && (details.collectionId || details.tagIds?.length)) await validateResourcePlacement(details);
        records.push(current ? { ...current, title: details.title, type: details.type } : newCard(details));
      }
      return writeCards(records);
    });
  }
};
