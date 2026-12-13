const recentLinkFields = ["id", "link", "title", "favicon", "status", "createdAt", "favorite"];

function recentLinkSummary(value) {
  if (!value || !isWebLink(value.link)) return null;
  const summary = Object.fromEntries(recentLinkFields.map(field => [field, value[field]]));
  summary.status = { pending: "INBOX", done: "COMPLETED" }[summary.status] || summary.status || "INBOX";
  return summary;
}

function createRecentLinks() {
  const links = new Map();
  return {
    apply(key, value) {
      if (!key.startsWith(cardKeyPrefix)) return false;
      const previous = links.get(key);
      const next = recentLinkSummary(value);
      if (next) links.set(key, next);
      else links.delete(key);
      return recentLinkFields.some(field => previous?.[field] !== next?.[field]);
    },
    latest() {
      const result = [];
      for (const card of links.values()) {
        if (card.status === "ARCHIVED") continue;
        const index = result.findIndex(current => (card.createdAt || 0) > (current.createdAt || 0));
        if (index >= 0) result.splice(index, 0, card);
        else if (result.length < 5) result.push(card);
        if (result.length > 5) result.pop();
      }
      return result;
    },
  };
}

async function readRecentLinkEntries(storage) {
  if (!storage.getKeys) return storage.get(null);
  const keys = await storage.getKeys();
  return storage.get([...keys.filter(key => key.startsWith(cardKeyPrefix)), preferencesKey, capturePausedKey]);
}
