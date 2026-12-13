const assistantPreferencesKey = "assistant:preferences";
const assistantDefaults = {
  enabled: false,
  language: "fr",
  detail: "standard",
  format: "structured",
  recommendations: true,
};

function normalizeAssistantConversation(item) {
  if (!item || typeof item.id !== "string" || !Array.isArray(item.messages)) return null;
  const messages = item.messages
    .filter((m) => m && ["user", "assistant"].includes(m.role) && typeof m.text === "string")
    .slice(-30)
    .map((m) => ({
      ...m,
      text: m.text.slice(0, 3200),
      sources: Array.isArray(m.sources)
        ? m.sources
            .filter(
              (source) =>
                source &&
                typeof source.id === "string" &&
                typeof source.title === "string" &&
                typeof source.basis === "string",
            )
            .slice(0, 5)
        : [],
    }));
  const refs = Array.isArray(item.references)
    ? item.references.filter((id) => typeof id === "string").slice(-60)
    : [];
  const results = Array.isArray(item.results)
    ? item.results.filter((r) => typeof r === "string").slice(-3)
    : [];
  const createdAt =
    item.createdAt ||
    (Number.isFinite(item.date) ? new Date(item.date).toISOString() : new Date().toISOString());
  const title =
    typeof item.title === "string" && item.title.trim()
      ? item.title.trim().slice(0, 90)
      : messages.find((m) => m.role === "user")?.text.slice(0, 70) || "Nouvelle conversation";
  return {
    ...item,
    messages,
    title,
    references: refs,
    results,
    createdAt,
    updatedAt: item.updatedAt || createdAt,
    status: "ACTIVE",
    context: {
      resources: Array.isArray(item.context?.resources)
        ? item.context.resources.filter((x) => typeof x === "string").slice(0, 12)
        : [],
      topic: typeof item.context?.topic === "string" ? item.context.topic.slice(0, 120) : "",
      intent: typeof item.context?.intent === "string" ? item.context.intent.slice(0, 50) : "",
    },
  };
}

async function assistantPreferences() {
  const stored = (await chrome.storage.local.get(assistantPreferencesKey))[assistantPreferencesKey] || {};
  return {
    enabled: stored.enabled === true,
    language: ["fr", "en"].includes(stored.language) ? stored.language : assistantDefaults.language,
    detail: ["short", "standard", "detailed"].includes(stored.detail)
      ? stored.detail
      : assistantDefaults.detail,
    format: ["structured", "paragraphs"].includes(stored.format) ? stored.format : assistantDefaults.format,
    recommendations: stored.recommendations !== false,
  };
}

function assistantHistoryPage(items, query, page, size = 8) {
  const term = searchText(query);
  const filtered = items.filter(
    (c) => !term || searchText([c.title, ...c.messages.map((m) => m.text)].join(" ")).includes(term),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / size));
  const index = Math.max(0, Math.min(pages - 1, page));
  return { items: filtered.slice(index * size, index * size + size), pages, index };
}
