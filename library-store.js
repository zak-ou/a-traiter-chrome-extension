const libraryKey = "library:catalog";
const collectionIcons = { folder: "▣", book: "▤", code: "⌘", star: "✦", idea: "◇" };
const cleanName = value => String(value ?? "").trim().replace(/\s+/g, " ");
const normalizedName = value => cleanName(value).normalize("NFC").toLocaleLowerCase("fr");
const tagMatchKey = value => normalizedName(value).normalize("NFD").replace(/[^\p{L}\p{N}]/gu, "");

function suggestCaptureTags(catalog, { title, description, domain, type }, proposed = []) {
  const catalogTags = catalog.tags || [];
  const normalize = value => normalizeSearch(String(value || "")).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const haystack = ` ${normalize([title, description, domain].filter(Boolean).join(" "))} `;
  const existingMatches = catalogTags.filter(tag => {
    const label = normalize(tag.name);
    return label.length >= 2 && haystack.includes(` ${label} `);
  }).sort((a, b) => b.name.length - a.name.length || a.name.localeCompare(b.name, "fr"));
  const typeLabel = resourceTypes[resourceType(type)][0];
  const source = String(domain || "").replace(/^www\./i, "").split(".").at(-2);
  const names = proposed.length ? proposed : [
    ...existingMatches.slice(0, 3).map(tag => tag.name),
    ...(source && /^[a-z0-9-]+$/i.test(source) && !["co", "com", "org", "net"].includes(source) ? [source] : []),
    typeLabel
  ];
  const seen = new Set();
  return names.flatMap(name => {
    const key = tagMatchKey(name);
    if (!key || seen.has(key)) return [];
    seen.add(key);
    const existing = catalogTags.find(tag => tagMatchKey(tag.name) === key);
    return [existing ? { id: existing.id, name: existing.name } : { id: null, name: cleanName(name).slice(0, 60) }];
  }).slice(0, 5);
}
const validColor = (value, fallback) => /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;

async function readLibrary(entries) {
  entries ??= await chrome.storage.local.get(null);
  const catalog = entries[libraryKey] || {};
  return {
    collections: catalog.collections || [],
    tags: catalog.tags || [],
    resources: Object.entries(entries).filter(([key, value]) => key.startsWith(cardKeyPrefix) && value)
      .map(([, value]) => readResource(value))
  };
}

function mutateLibrary(change) {
  return serializeResourceWrite(async () => {
    const stored = await chrome.storage.local.get(null);
    const state = await readLibrary(stored);
    state.entries = stored;
    state.writes = {};
    const affected = new Set();
    const updatedAt = Date.now();
    const result = await change(state, affected, updatedAt);
    const catalog = {version:1, collections:state.collections, tags:state.tags};
    const entries = {...state.writes};
    if (JSON.stringify(stored[libraryKey]) !== JSON.stringify(catalog)) entries[libraryKey] = catalog;
    for (const card of affected) entries[cardKeyPrefix + card.id] = { ...card, updatedAt };
    if (Object.keys(entries).length) await writeLocalLibrary(entries);
    return result;
  });
}

async function validateResourcePlacement({ collectionId, tagIds }) {
  const { collections = [], tags = [] } = (await chrome.storage.local.get(libraryKey))[libraryKey] || {};
  if (collectionId && !collections.some(item => item.id === collectionId)) throw new Error("La collection a été supprimée.");
  if (tagIds?.some(id => !tags.some(item => item.id === id))) throw new Error("Un tag a été supprimé.");
}

function childrenOf(collections, parentId) {
  return collections.filter(item => item.parentId === parentId)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "fr"));
}

function pathTo(collections, id) {
  const path = [];
  const seen = new Set();
  while (id && !seen.has(id)) {
    const item = collections.find(entry => entry.id === id);
    if (!item) break;
    path.unshift(item);
    seen.add(id);
    id = item.parentId;
  }
  return path;
}

function descendantsOf(collections, id) {
  return collections.filter(item => item.id !== id && pathTo(collections, item.id).some(parent => parent.id === id));
}

function collectionTree(collections, parentId = null) {
  return childrenOf(collections, parentId).map(item => ({ ...item, children: collectionTree(collections, item.id) }));
}

function requireItem(items, id) {
  const item = items.find(entry => entry.id === id);
  if (!item) throw new Error("Cet élément a été supprimé.");
  return item;
}

function validateCollection(collections, item) {
  if (!item.name) throw new Error("Saisis un nom de collection.");
  if (item.parentId) {
    requireItem(collections, item.parentId);
    if (pathTo(collections, item.parentId).some(parent => parent.id === item.id)) {
      throw new Error("Cette destination créerait une boucle.");
    }
  }
  if (collections.some(other => other.id !== item.id && other.parentId === item.parentId &&
      normalizedName(other.name) === normalizedName(item.name))) {
    throw new Error(`Une collection « ${item.name} » existe déjà à cet emplacement.`);
  }
}

function transferCollection(state, affected, id, { resourceTarget, childTarget, childNames = {} }) {
  requireItem(state.collections, id);
  for (const target of [resourceTarget, childTarget]) {
    if (!target) continue;
    requireItem(state.collections, target);
    if (pathTo(state.collections, target).some(item => item.id === id)) {
      throw new Error("Choisis une destination hors de la branche supprimée.");
    }
  }
  const children = childrenOf(state.collections, id);
  state.collections = state.collections.filter(item => item.id !== id && item.parentId !== id);
  for (const child of children) {
    const item = { ...child, parentId: childTarget, name: cleanName(childNames[child.id] ?? child.name), updatedAt: Date.now() };
    validateCollection(state.collections, item);
    state.collections.push(item);
  }
  for (const card of state.resources) {
    if (card.collectionId !== id) continue;
    card.collectionId = resourceTarget;
    affected.add(card);
  }
}

const collectionManager = {
  async getAll() { return (await readLibrary()).collections; },
  async get(id) { return (await this.getAll()).find(item => item.id === id); },
  async getChildren(id) { return childrenOf(await this.getAll(), id); },
  async getDescendants(id) { return descendantsOf(await this.getAll(), id); },
  async getAncestors(id) { return (await this.getPath(id)).slice(0, -1); },
  async getPath(id) { return pathTo(await this.getAll(), id); },
  async getTree() { return collectionTree(await this.getAll()); },
  async getResources(id, includeDescendants = false) {
    const state = await readLibrary();
    return libraryResources(state, { collectionId: id, includeDescendants });
  },
  save(details, id) {
    return mutateLibrary(state => stageCollection(state, details, id));
  },
  move(id, parentId) { return this.save({ parentId }, id); },
  remove(id, options) { return mutateLibrary((state, affected) => transferCollection(state, affected, id, options)); },
  merge(id, target, childNames) {
    if (!target) throw new Error("Choisis une collection cible.");
    return this.remove(id, { resourceTarget: target, childTarget: target, childNames });
  }
};

function saveTagRecord(state, details, id) {
  const current = id ? requireItem(state.tags, id) : { id: crypto.randomUUID(), createdAt: Date.now() };
  const values = { ...current, ...details };
  const name = cleanName(values.name);
  if (!name) throw new Error("Saisis un nom de tag.");
  if (state.tags.some(tag => tag.id !== id && tag.normalizedName === normalizedName(name))) {
    throw new Error("Ce tag existe déjà.");
  }
  const tag = {
    ...current, name, normalizedName: normalizedName(name), color: validColor(values.color, "#22a06b"),
    description: String(values.description || "").trim(), updatedAt: Date.now()
  };
  state.tags = [...state.tags.filter(item => item.id !== tag.id), tag];
  return tag;
}

function resolveSuggestedTags(state, tags, names) {
  if (!Array.isArray(names) || names.length > 8 || names.some(name =>
    typeof name !== "string" || name.length > 60 || !tagMatchKey(name))) throw new Error("Suggestions de tags invalides.");
  const ids = names.map(name => {
    const existing = state.tags.find(tag => tagMatchKey(tag.name) === tagMatchKey(name));
    return (existing || saveTagRecord(state, { name })).id;
  });
  return [...new Set([...(tags || []), ...ids])];
}

function createOrganizedResource(state, affected, details) {
  const { newTagNames = [], newCollectionName, ...fields } = details;
  if (fields.collectionId) requireItem(state.collections, fields.collectionId);
  for (const id of fields.tagIds || []) requireItem(state.tags, id);
  if (!fields.collectionId && newCollectionName) {
    const name = cleanName(newCollectionName);
    if (typeof newCollectionName !== "string" || !name || name.length > 80) throw new Error("Nom de collection invalide.");
    let collection = state.collections.find(item => item.parentId === null && normalizedName(item.name) === normalizedName(name));
    if (!collection) {
      const date = Date.now();
      collection = { id: crypto.randomUUID(), name, parentId: null, description: "", color: "#6366f1",
        icon: "folder", sortOrder: 0, createdAt: date, updatedAt: date };
      validateCollection(state.collections, collection);
      state.collections.push(collection);
    }
    fields.collectionId = collection.id;
  }
  const card = newCard({ ...fields, tagIds: resolveSuggestedTags(state, fields.tagIds, newTagNames) });
  affected.add(card);
  return card;
}

const tagManager = {
  async getAll() { return (await readLibrary()).tags; },
  async get(id) { return (await this.getAll()).find(tag => tag.id === id); },
  async find(name) { return (await this.getAll()).find(tag => tag.normalizedName === normalizedName(name)); },
  async search(query) { return (await this.getAll()).filter(tag => tag.normalizedName.includes(normalizedName(query))); },
  async getResources(id) { return (await readLibrary()).resources.filter(card => card.tagIds?.includes(id)); },
  async forResource(id) {
    const state = await readLibrary();
    const card = requireItem(state.resources, id);
    return state.tags.filter(tag => card.tagIds?.includes(tag.id));
  },
  async popular() {
    const { tags, resources } = await readLibrary();
    return tags.map(tag => ({ ...tag, count: resources.filter(card => card.tagIds?.includes(tag.id)).length }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "fr"));
  },
  save(details, id) { return mutateLibrary(state => saveTagRecord(state, details, id)); },
  remove(id) { return this.merge(id, null); },
  merge(id, target) {
    return mutateLibrary((state, affected) => stageTagMerge(state, affected, id, target));
  },
  assign(resourceId, tagId) { return changeResources([resourceId], { addTags: [tagId] }); },
  unassign(resourceId, tagId) { return changeResources([resourceId], { removeTags: [tagId] }); }
};

function changeResources(ids, changes) {
  return mutateLibrary((state, affected) => {
    stageResources(state, affected, ids, changes);
    const fields = [];
    if (Object.hasOwn(changes, "collectionId")) fields.push("collectionId");
    if (changes.addTags || changes.removeTags) fields.push("tagIds");
    for (const card of affected) {
      card.manuallyEditedFields = [...new Set([...(card.manuallyEditedFields || []), ...fields])];
    }
  });
}

function libraryResources(state, { collectionId, includeDescendants, tagIds = [], tagMode = "AND", withoutTags } = {}) {
  const collections = new Set(state.collections.map(item => item.id));
  const tags = new Set(state.tags.map(item => item.id));
  const descendants = new Set(includeDescendants && collectionId ? descendantsOf(state.collections, collectionId).map(item => item.id) : []);
  return state.resources.filter(card => {
    const collection = collections.has(card.collectionId) ? card.collectionId : null;
    const assigned = (card.tagIds || []).filter(id => tags.has(id));
    if (collectionId !== undefined && collection !== collectionId && !descendants.has(collection)) return false;
    if (withoutTags) return assigned.length === 0;
    if (!tagIds.length) return true;
    return tagMode === "OR" ? tagIds.some(id => assigned.includes(id)) : tagIds.every(id => assigned.includes(id));
  });
}

async function getLibraryOverview() {
  const state = await readLibrary();
  return { collections: collectionTree(state.collections), tags: state.tags, unclassified: libraryResources(state, { collectionId: null }) };
}

async function migrateLibraryTags() {
  const state = await readLibrary();
  if (!state.resources.some(card => Array.isArray(card.tags))) return;
  await mutateLibrary((latest, affected) => {
    for (const card of latest.resources) {
      if (!Array.isArray(card.tags)) continue;
      const ids = card.tags.filter(name => typeof name === "string" && cleanName(name)).map(name =>
        (latest.tags.find(tag => tag.normalizedName === normalizedName(name)) || saveTagRecord(latest, { name })).id);
      card.tagIds = [...new Set([...(card.tagIds || []), ...ids])];
      delete card.tags;
      affected.add(card);
    }
  });
}

// Shared staging functions run inside mutateLibrary, including grouped organizer edits.
function stageCollection(state, details, id) {
  const existing = id ? requireItem(state.collections, id) : { id: crypto.randomUUID(), createdAt: Date.now() };
  const values = { ...existing, ...details };
  const collection = {
    ...existing, name: cleanName(values.name), description: String(values.description || "").trim(),
    parentId: values.parentId || null, color: validColor(values.color, "#6366f1"),
    icon: Object.hasOwn(collectionIcons, values.icon) ? values.icon : "folder",
    sortOrder: Number.isFinite(values.sortOrder) ? values.sortOrder : 0, updatedAt: Date.now()
  };
  validateCollection(state.collections, collection);
  state.collections = [...state.collections.filter(item => item.id !== existing.id), collection];
  return collection;
}

function stageCollectionPath(state, names) {
  let parentId = null;
  for (const name of names) {
    const existing = state.collections.find(item =>
      item.parentId === parentId && normalizedName(item.name) === normalizedName(name));
    parentId = (existing || stageCollection(state, {name, parentId})).id;
  }
  return parentId;
}

function stageTagMerge(state, affected, id, target) {
  requireItem(state.tags, id);
  if (target === id) throw new Error("Choisis un autre tag.");
  if (target) requireItem(state.tags, target);
  state.tags = state.tags.filter(tag => tag.id !== id);
  for (const card of state.resources) {
    if (!card.tagIds?.includes(id)) continue;
    card.tagIds = [...new Set(card.tagIds.flatMap(tag => tag === id ? (target ? [target] : []) : [tag]))];
    affected.add(card);
  }
}

function stageResources(state, affected, ids, changes) {
  if (changes.collectionId) requireItem(state.collections, changes.collectionId);
  for (const id of [...changes.addTags || [], ...changes.removeTags || []]) requireItem(state.tags, id);
  if (changes.status && !Object.hasOwn(resourceStatuses, changes.status)) throw new Error("Statut invalide.");
  if (changes.priority && !Object.hasOwn(resourcePriorities, changes.priority)) throw new Error("Priorité invalide.");
  for (const id of new Set(ids)) {
    const card = requireItem(state.resources, id);
    for (const field of ["collectionId", "priority", "favorite"]) {
      if (Object.hasOwn(changes, field)) card[field] = changes[field];
    }
    if (changes.addTags || changes.removeTags) {
      card.tagIds = [...new Set([...(card.tagIds || []), ...(changes.addTags || [])])]
        .filter(tag => !changes.removeTags?.includes(tag));
    }
    if (changes.status && changes.status !== card.status) {
      card.previousStatus = changes.status === "ARCHIVED" ? card.status : null;
      card.status = changes.status;
    }
    if (changes.restore && card.status === "ARCHIVED") {
      card.status = card.previousStatus || "INBOX";
      card.previousStatus = null;
    }
    affected.add(card);
  }
}
