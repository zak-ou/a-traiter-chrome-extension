const orgSeals = new WeakMap();
const orgMerge = (op) => op.type.startsWith("MERGE_");
function decideOrganization(plan, ops, status) {
  if (plan.status !== "PENDING_REVIEW") throw Error("Relance l’analyse.");
  const known=new Set(plan.operations);
  for (const op of ops) {
    if (!known.has(op)) throw Error("Suggestion inconnue");
    op.status = status;
    orgSeals.delete(op);
    if (status === "ACCEPTED") orgSeals.set(op, JSON.stringify(op));
  }
}
function editOrganization(plan, op, target) {
  decideOrganization(plan, [op], "PENDING");
  op.target = target;
  op.reason = "Choix modifié manuellement";
  op.confidence = null;
}
function organizationPlan(snapshot, options) {
  const plan = {
    id: orgId(),
    createdAt: snapshot.generatedAt,
    libraryFingerprint: snapshot.fingerprint,
    status: "PENDING_REVIEW",
    snapshot,
    options,
    operations: [],
    apiMs: 0,
    get acceptedOperations() {
      return this.operations.filter((op) => op.status === "ACCEPTED");
    },
    get rejectedOperations() {
      return this.operations.filter((op) => op.status === "REJECTED");
    },
    get summary() {
      return orgCounts(this.operations, (op) => op.type);
    },
  };
  plan.propose = (type, source, target, reason, confidence = 0.75) => {
    if (!reason?.trim()) return;
    const resourceIds = snapshot.versions.has(source) ? [source] : [];
    const op = {
      id: orgId(),
      type,
      source,
      target,
      resourceIds,
      reason,
      confidence,
      status: "PENDING",
      impact: type.startsWith("MERGE_") || type === "REMOVE_TAG" ? "HIGH" : "LOW",
    };
    plan.operations.push(op);
    return op;
  };
  return plan;
}

async function planSelectedCollections(options, ids, signal, progress) {
  const start = performance.now();
  const snapshot = await librarySnapshot(options, signal, (i, n) => progress("Inventaire · " + i + " / " + n));
  const plan = organizationPlan(snapshot, options);
  const {issues} = optimizeCatalog(snapshot, options, plan.propose, ids);
  const aiPaths = new Map();
  for (const card of snapshot.resources) {
    const suggestion = card.analysis?.suggestedCollection;
    if (!ids.has(card.id) || (card.collectionId && options.preserveClasses) ||
        card.decisions.collection === "rejected" || !suggestion?.proposedPath?.length ||
        snapshot.collections.some(collection => collection.id === suggestion.existingCollectionId)) continue;
    aiPaths.set(card.id, suggestion.proposedPath);
  }
  plan.operations = plan.operations.filter(op => op.type === "MOVE_RESOURCE" && !aiPaths.has(op.source));
  const placed = new Set(plan.operations.map(op => op.source));
  const candidates = snapshot.resources.filter(card =>
    ids.has(card.id) && !placed.has(card.id) && (!card.collectionId || !options.preserveClasses) &&
    card.decisions.collection !== "rejected");
  const pathFor = card => {
    const label = resourceTypes[card.type][0];
    return aiPaths.get(card.id) || [label === "Autre" ? "Documents à classer" : label];
  };
  const groups = Map.groupBy(candidates, card => JSON.stringify(pathFor(card).map(normalizedName)));
  for (const cards of groups.values()) {
    const path = pathFor(cards[0]);
    const reason = cards.some(card => aiPaths.has(card.id)) ? "Chemin suggéré par l’analyse IA" : "Type de ressource";
    const existing = path.reduce((parent, name) => parent === undefined ? undefined :
      snapshot.collections.find(collection =>
        collection.parentId === (parent?.id || null) && normalizedName(collection.name) === normalizedName(name)), null);
    if (existing) {
      for (const card of cards) {
        if (card.collectionId !== existing.id) plan.propose("MOVE_RESOURCE", card.id, existing.id, reason);
      }
    } else {
      const op = plan.propose("CREATE_COLLECTION_WITH_RESOURCES", null, path.at(-1), reason);
      op.parentPath = path.slice(0, -1);
      op.resourceIds = cards.map(card => card.id);
    }
  }
  signal.throwIfAborted();
  return Object.assign(plan, {groups: [], relationships: [], issues, localMs: performance.now() - start});
}

async function analyzeOrganizer(
  settings = {},
  signal = new AbortController().signal,
  progress = () => {},
  selected = null,
) {
  const options = { ...organizerDefaults, ...settings };
  if (
    !options.enabled ||
    !Number.isInteger(options.batch) ||
    options.batch < 4 ||
    options.batch > 500 ||
    !(options.threshold >= 30 && options.threshold <= 100)
  )
    throw Error("Vérifie les paramètres.");
  const start = performance.now();
  const snapshot = await librarySnapshot(options, signal, (i, n) =>
    progress("Inventaire · " + i + " / " + n),
  );
  const plan = organizationPlan(snapshot, options);
  const pairs = await detectPairs(snapshot, options, signal, (i, n) =>
    progress("Comparaisons · " + i + " / " + n),
  );
  const catalog = optimizeCatalog(snapshot, options, plan.propose, selected);
  if (selected) {
    plan.operations = plan.operations.filter((op) => selected.has(op.source));
    pairs.candidates = pairs.candidates.filter((p) => p.items.every((r) => selected.has(r.id)));
  }
  Object.assign(plan, {
    groups: pairs.groups,
    relationships: pairs.relationships,
    issues: catalog.issues,
    localMs: performance.now() - start,
  });
  if (options.ai) {
    const queue = [];
    const categories = [
      catalog.candidates.filter((x) => x.kind === "collections"),
      catalog.candidates.filter((x) => x.kind === "tags"),
      pairs.candidates,
    ];
    for (let i = 0; i < Math.max(...categories.map((c) => c.length)); i++)
      for (const category of categories) if (category[i]) queue.push(category[i]);
    await enrichOrganizer(plan, queue, signal, progress);
  }
  signal.throwIfAborted();
  return plan;
}
