const searchWeights = {
  title: 9, improvedTitle: 7, originalTitle: 6, tags: 6, collection: 5, description: 4, summary: 3,
  note: 3, concepts: 4, link: 2, domain: 2
};
const searchSorts = {
  relevance: "Pertinence", createdAt: "Date d’ajout", updatedAt: "Modification",
  lastViewedAt: "Dernière consultation", title: "Titre", priority: "Priorité", type: "Type"
};
const searchText = value => normalizeSearch(String(value ?? "")).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const textTokens = value => value ? value.split(" ") : [];

function buildSearchIndex(state) {
  const collections = new Map(state.collections.map(item => [item.id, pathTo(state.collections, item.id).map(part => part.name).join(" ")]));
  const tags = new Map(state.tags.map(item => [item.id, item.name]));
  return new Map(state.resources.map(card => {
    const fields = {
      ...card, tags: (card.tagIds || []).map(id => tags.get(id)).filter(Boolean).join(" "),
      collection: collections.get(card.collectionId), concepts: (card.keyConcepts || []).join(" ")
    };
    return [card.id, Object.entries(searchWeights).map(([key, weight]) => {
      const text = searchText(fields[key]);
      return { weight, text, words: [...new Set(textTokens(text))] };
    }).filter(field => field.text)];
  }));
}

function closeWord(a, b) {
  if (a.length < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, differences = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++differences > 1) return false;
    if (a.length === b.length && a[i] === b[j + 1] && a[i + 1] === b[j]) {
      i += 2;
      j += 2;
    } else {
      if (a.length >= b.length) i++;
      if (b.length >= a.length) j++;
    }
  }
  return differences + a.length - i + b.length - j <= 1;
}

function relevance(fields, phrase, tokens) {
  let score = 0;
  for (const token of tokens) {
    let exact = 0, fuzzy = 0;
    for (const { weight, words } of fields) {
      if (words.includes(token)) exact = Math.max(exact, weight * 4);
      else if (words.some(word => word.includes(token))) exact = Math.max(exact, weight * 2);
      else if (!exact && words.some(word => closeWord(token, word))) fuzzy = Math.max(fuzzy, weight);
    }
    if (!exact && !fuzzy) return 0;
    score += exact ? 100 + exact : fuzzy;
  }
  for (const { weight, text } of fields) {
    if (text === phrase) score += weight * 5;
    else if (text.includes(phrase)) score += weight * 2;
  }
  return score;
}

function searchResources(query, { state, index = buildSearchIndex(state), filters = {}, sort = {} }) {
  const phrase = searchText(query);
  const tokens = [...new Set(textTokens(phrase))];
  const priorities = { LOW: 1, MEDIUM: 2, HIGH: 3 };
  const getValue = card => sort.field === "priority" ? priorities[card.priority] || 0
    : sort.field === "type" ? resourceTypes[resourceType(card.type)][0] : card[sort.field] ?? 0;
  const matches = libraryResources(state, filters).filter(card =>
    (!filters.type || resourceType(card.type) === filters.type) &&
    (!filters.status || card.status === filters.status) &&
    (!filters.priority || card.priority === filters.priority) &&
    (!filters.favorite || card.favorite) &&
    (!filters.requiredTag || card.tagIds?.includes(filters.requiredTag)) &&
    (!filters.domain || normalizeSearch(card.domain || "").includes(normalizeSearch(filters.domain.trim()))) &&
    (!filters.language || normalizeSearch(card.language || "") === normalizeSearch(filters.language.trim())) &&
    (!filters.difficulty || normalizeSearch(card.difficulty || "") === normalizeSearch(filters.difficulty.trim())) &&
    (!filters.addedSince || card.createdAt >= filters.addedSince) &&
    (!filters.viewedSince || card.lastViewedAt >= filters.viewedSince) &&
    (!filters.viewedOnly || card.lastViewedAt)
  ).map(card => ({ card, score: tokens.length ? relevance(index.get(card.id) || [], phrase, tokens) : 0 }))
    .filter(result => !tokens.length || result.score > 0);
  const direction = sort.direction === "asc" ? 1 : -1;
  return matches.sort((a, b) => {
    if (sort.field && sort.field !== "relevance") {
      const x = getValue(a.card), y = getValue(b.card);
      const comparison = typeof x === "string" || typeof y === "string"
        ? String(x).localeCompare(String(y), "fr", { sensitivity: "base" }) : x - y;
      if (comparison) return direction * comparison;
    } else if (a.score !== b.score) return direction * (a.score - b.score);
    return b.card.createdAt - a.card.createdAt || String(a.card.id).localeCompare(String(b.card.id));
  });
}

function recentlyAdded(state, limit = 5) {
  return [...state.resources].sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);
}

function recentlyViewed(state, limit = 5) {
  return state.resources.filter(card => card.lastViewedAt).sort((a, b) => b.lastViewedAt - a.lastViewedAt).slice(0, limit);
}

function libraryStatistics(state) {
  const status = {}, types = {}, collections = {}, tags = {}, pendingCollections = {};
  const collectionIds = new Set(state.collections.map(item => item.id));
  let favorites = 0, inbox = 0;
  for (const card of state.resources) {
    status[card.status] = (status[card.status] || 0) + 1;
    const type = resourceType(card.type);
    types[type] = (types[type] || 0) + 1;
    if (card.favorite) favorites++;
    if (!collectionIds.has(card.collectionId)) inbox++;
    else {
      collections[card.collectionId] = (collections[card.collectionId] || 0) + 1;
      if (resourceView(card.status) === "pending") pendingCollections[card.collectionId] = (pendingCollections[card.collectionId] || 0) + 1;
    }
    for (const id of new Set(card.tagIds || [])) tags[id] = (tags[id] || 0) + 1;
  }
  return { total: state.resources.length, status, types, collections, tags, pendingCollections, favorites, inbox };
}
