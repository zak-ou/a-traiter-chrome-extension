const organizerDefaults = {
  enabled: true,
  ai: false,
  batch: 50,
  threshold: 65,
  descriptions: false,
  summaries: false,
  notes: false,
  afterCapture: false,
  preserveClasses: true,
  preserveTags: true,
  duplicates: true,
};
const orgId = () => crypto.randomUUID();
const orgIndex = (items) => new Map(items.map((item) => [item.id, item]));
const orgCounts = (items, key) =>
  Object.fromEntries(Object.entries(Object.groupBy(items, key)).map(([k, v]) => [k, v.length]));
// Chrome storage may reorder object keys on round trip.
const orgHash = (value) =>
  analysisHash(
    JSON.stringify(value, (_, v) =>
      v && typeof v === "object" && !Array.isArray(v)
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, v[k]]),
          )
        : v,
    ),
  );
const orgPause = () => new Promise((resolve) => setTimeout(resolve, 0));

async function librarySnapshot(options, signal, progress) {
  const entries = await chrome.storage.local.get(null);
  const { resources, collections, tags } = await readLibrary(entries);
  const versions = new Map();
  const cards = [];
  for (let i = 0; i < resources.length; i += options.batch) {
    signal.throwIfAborted();
    cards.push(
      ...(await Promise.all(
        resources.slice(i, i + options.batch).map(async (card) => {
          const {
            id,
            title,
            link,
            createdAt,
            description,
            summary,
            collectionId,
            tagIds,
            note,
            duplicateOf,
            status,
          } = card;
          const cached = entries[analysisPrefix + id]?.result;
          const valid =
            cached?.promptVersion === analysisPromptVersion &&
            cached.sourceFingerprint ===
              (await analysisHash([analysisMetadata(card), card.extractedContent || ""]));
          const analysis = valid ? cached.analysis : null;
          versions.set(id, await orgHash(card));
          return {
            id,
            title: title || "",
            link,
            domain: getDomain(link),
            createdAt,
            description,
            summary,
            collectionId,
            tagIds: tagIds || [],
            note,
            duplicateOf,
            status,
            type: resourceType(card.type),
            analysis,
            analysisRevision: cached?.id || null,
            decisions: valid ? cached.decisions || {} : {},
            publicPage:
              card.captureMethod !== "selection" && card.type !== "NOTE" && eligibleAutomaticCapture(card),
            concepts: [...(card.keyConcepts || []), ...(analysis?.keyConcepts || [])].map((c) => c.name || c),
            contentHash: card.extractedContent?.trim() ? await orgHash(card.extractedContent) : null,
          };
        }),
      )),
    );
    progress(cards.length, resources.length);
    await orgPause();
  }
  const needs = {
    "Sans collection": (r) => !r.collectionId,
    "Sans tags": (r) => !r.tagIds.length,
    "Sans résumé": (r) => !r.summary,
    "Sans analyse valide": (r) => !r.analysis,
    "Type inconnu": (r) => r.type === "OTHER",
    "À réviser": (r) => r.status === "INBOX" || r.analysis?.confidence < 0.6,
  };
  for (const r of cards) r.needs = Object.keys(needs).filter((k) => needs[k](r));
  const statistics = {
    Ressources: cards.length,
    Collections: collections.length,
    Tags: tags.length,
    ...Object.fromEntries(Object.keys(needs).map((k) => [k, cards.filter(needs[k]).length])),
  };
  return {
    generatedAt: new Date().toISOString(),
    resources: cards,
    collections,
    tags,
    versions,
    statistics,
    byType: orgCounts(cards, (r) => r.type),
    byCollection: orgCounts(cards, (r) => r.collectionId || ""),
    fingerprint: await orgHash([collections, tags, [...versions].sort()]),
    reviews: entries["org:reviews"] || {},
  };
}
