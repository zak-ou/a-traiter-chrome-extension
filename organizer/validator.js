const orgFields = ["tagIds", "collectionId", "duplicateOf", "type", "summary"];
const orgSame = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function validateOperations(plan, state, ops) {
  const claimed = new Set(),
    s = plan.snapshot;
  const cards = orgIndex(s.resources),
    merged = new Set(ops.filter((op) => op.type === "MERGE_COLLECTIONS").map((op) => op.source));
  const fail = () => {
    throw Error("Conflit ou plan obsolète. Relance l’analyse et valide les choix.");
  };
  if (!ops.length || plan.status !== "PENDING_REVIEW" || !plan.options.enabled) fail();
  const claim = (key) => {
    if (claimed.has(key)) fail();
    claimed.add(key);
  };
  if (!orgSame(s.collections, state.collections) || !orgSame(s.tags, state.tags)) fail();
  for (const op of ops) {
    if (orgSeals.get(op) !== JSON.stringify(op)) fail();
    const { type, source, target } = op;
    if (!target || typeof target !== "string" || target.length > 2200) fail();
    if (orgMerge(op)) {
      const tags = type === "MERGE_TAGS";
      if (source === target) fail();
      for (const id of [source, target]) claim((tags ? "tag:" : "collection:") + id);
      const uses = (r) => (tags ? r.tagIds?.includes(source) : r.collectionId === source);
      if (
        !orgSame(
          s.resources
            .filter(uses)
            .map((r) => r.id)
            .sort(),
          state.resources
            .filter(uses)
            .map((r) => r.id)
            .sort(),
        )
      )
        fail();
      for (const r of s.resources.filter(uses)) claim(r.id + ":" + source);
    } else if (type === "CREATE_COLLECTION" || type === "CREATE_COLLECTION_WITH_RESOURCES") {
      const path = [...(op.parentPath || []), target];
      claim("new:" + source + ":" + JSON.stringify(path.map(normalizedName)));
      if (type === "CREATE_COLLECTION_WITH_RESOURCES") {
        if (!op.resourceIds.length || source !== null || path.length > 4 ||
            path.some(name => typeof name !== "string" || !name.trim() || name.length > 120)) fail();
        for (const id of op.resourceIds) {
          const card = cards.get(id);
          if (!card || (plan.options.preserveClasses && card.collectionId) || merged.has(card.collectionId)) fail();
          claim(id + ":MOVE_RESOURCE");
        }
      }
    }
    else if (type.endsWith("_COLLECTION")) claim("collection:" + source);
    else {
      const r = cards.get(source);
      if (!r) fail();
      if (
        (type === "MOVE_RESOURCE" && plan.options.preserveClasses && r.collectionId) ||
        (type === "REMOVE_TAG" && plan.options.preserveTags) ||
        (type === "ADD_SUMMARY" && r.summary) ||
        (type === "UPDATE_RESOURCE_CLASSIFICATION" &&
          (r.type !== "OTHER" || !Object.hasOwn(resourceTypes, target))) ||
        (type === "ASSIGN_TAG" && r.tagIds.includes(target)) ||
        (type === "REMOVE_TAG" && !r.tagIds.includes(target))
      )
        fail();
      claim(source + ":" + (type.endsWith("_TAG") ? target : type));
      if (type === "MARK_DUPLICATE") {
        if (
          !plan.groups.some((g) => [source, target].every((id) => g.items.some((x) => x.id === id))) ||
          source === target
        )
          fail();
      }
    }
  }
  for (const op of ops) {
    if (
      op.type === "MOVE_RESOURCE" &&
      (merged.has(op.target) || merged.has(cards.get(op.source).collectionId))
    )
      fail();
    if (
      (op.type === "CREATE_COLLECTION" && merged.has(op.source)) ||
      (op.type === "MOVE_COLLECTION" && merged.has(op.target))
    )
      fail();
    if (op.type.endsWith("_TAG") && claimed.has("tag:" + op.target)) fail();
    if (op.type === "MARK_DUPLICATE" && claimed.has(op.target + ":MARK_DUPLICATE")) fail();
  }
}

async function checkVersions(plan, state, affected, ops) {
  const cards = orgIndex(state.resources),
    prior = orgIndex(plan.snapshot.resources);
  const ids = new Set([...affected].map((r) => r.id));
  for (const op of ops) if (op.type === "MARK_DUPLICATE") ids.add(op.target);
  await Promise.all(
    [...ids].map(async (id) => {
      const original = state.entries[cardKeyPrefix + id];
      if (
        !cards.has(id) ||
        !original ||
        prior.get(id)?.analysisRevision !== (state.entries[analysisPrefix + id]?.result?.id || null) ||
        (await orgHash(readResource(original))) !== plan.snapshot.versions.get(id)
      )
        throw Error("Fiche modifiée · " + id + " · relance l’analyse.");
    }),
  );
}
