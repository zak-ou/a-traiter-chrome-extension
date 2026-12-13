function agentCard(card) {
  return {
    id: card.id,
    title: cleanAnalysisText(card.title, 130),
    domain: card.domain,
    type: card.type,
    collectionId: card.collectionId,
    tagIds: card.tagIds,
    createdAt: card.createdAt,
    status: card.status,
  };
}
const agentPublic = (card) => eligibleAutomaticCapture(card) && card.captureSource !== "SELECTION";
const agentRequire = (items, id) => requireItem(items, id);

async function agentRead(name, args, context) {
  if (name === "retrieve_knowledge") return retrieveKnowledge(args, context);
  const state = await readLibrary();
  const resources = state.resources.filter(agentPublic);
  const searchable = { ...state, resources: resources.map(({ note, extractedContent, ...card }) => card) };
  const card = (id) => agentRequire(resources, id);
  const matches = () =>
    searchResources(args.query || "", {
      state: searchable,
      filters: {
        collectionId: args.unclassified ? null : args.collectionId,
        addedSince: args.days ? Date.now() - args.days * 86400000 : null,
        type: args.category,
      },
    })
      .map((result) => result.card)
      .filter((r) => !args.unclassified || !r.collectionId);
  switch (name) {
    case "search_resources": {
      if (args.collectionId) agentRequire(state.collections, args.collectionId);
      const key = JSON.stringify(args);
      if (context.searches.has(key)) return context.searches.get(key);
      const results = matches();
      const data = { total: results.length, resources: results.slice(0, args.limit || 8).map(agentCard) };
      context.searches.set(key, data);
      return data;
    }
    case "get_resource":
      return agentCard(card(args.id));
    case "get_resource_details":
    case "compare_resources":
    case "classify_resources":
    case "summarize_resources": {
      const result = [];
      for (const id of args.ids || [args.id]) {
        const r = card(id);
        const record = await resourceAnalysisRecord(id);
        const valid =
          record.result?.promptVersion === analysisPromptVersion &&
          record.result.sourceFingerprint ===
            (await analysisHash([analysisMetadata(r), r.extractedContent || ""]));
        const a = valid && record.result.analysis;
        result.push({
          ...agentCard(r),
          analysis: a
            ? {
                summary: cleanAnalysisText(a.summary, 240),
                subject: cleanAnalysisText(a.mainSubject, 100),
                type: a.resourceType,
                tags: a.tags.slice(0, 5).map((tag) => cleanAnalysisText(tag, 60)),
              }
            : null,
        });
      }
      return result;
    }
    case "list_collections":
      return state.collections
        .filter((c) => !args.query || searchText(c.name).includes(searchText(args.query)))
        .slice(0, 30)
        .map((c) => ({ id: c.id, name: cleanAnalysisText(c.name, 100), parentId: c.parentId }));
    case "get_collection_details": {
      const c = agentRequire(state.collections, args.id);
      return {
        id: c.id,
        path: pathTo(state.collections, c.id).map((x) => cleanAnalysisText(x.name, 100)),
        children: childrenOf(state.collections, c.id)
          .slice(0, 20)
          .map((x) => ({ id: x.id, name: cleanAnalysisText(x.name, 100) })),
        total: state.resources.filter((r) => r.collectionId === c.id).length,
      };
    }
    case "list_tags": {
      const counts = new Map();
      for (const r of state.resources)
        for (const id of r.tagIds || []) counts.set(id, (counts.get(id) || 0) + 1);
      return state.tags
        .filter(
          (t) =>
            (!args.unused || !counts.has(t.id)) &&
            (!args.query || searchText(t.name).includes(searchText(args.query))),
        )
        .slice(0, 30)
        .map((t) => ({ id: t.id, name: cleanAnalysisText(t.name, 100), count: counts.get(t.id) || 0 }));
    }
    case "get_library_stats": {
      const items = args.query ? matches() : state.resources;
      return {
        total: items.length,
        collections: state.collections.length,
        tags: state.tags.length,
        domains: Object.entries(orgCounts(items, (r) => getDomain(r.link)))
          .filter(([domain]) => domain)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 8),
      };
    }
    case "find_similar_resources":
    case "analyze_library":
    case "generate_organization_plan": {
      if (args.id) card(args.id);
      if (args.ids) args.ids.forEach(card);
      if (args.ids || !context.organization) {
        const saved = (await chrome.storage.local.get("org:settings"))["org:settings"];
        const selected = args.ids ? new Set(args.ids) : null;
        context.organization = await analyzeOrganizer(
          { ...saved, ai: false },
          context.signal,
          context.progress,
          selected,
        );
      }
      const plan = context.organization;
      if (name === "generate_organization_plan") return agentPlanSummary(plan);
      if (name === "analyze_library")
        return {
          statistics: plan.snapshot.statistics,
          groups: plan.groups.length,
          collections: plan.issues.collections.length,
          tags: plan.issues.tags.length,
        };
      return plan.groups
        .filter(
          (g) => g.items.every((r) => r.publicPage) && (!args.id || g.items.some((r) => r.id === args.id)),
        )
        .slice(0, 8)
        .map((g) => ({ type: g.matchType, resources: g.items.slice(0, 5).map(agentCard) }));
    }
    case "get_organization_plan":
      return agentPlanSummary(context.organization);
    case "validate_organization_plan": {
      const plan = context.organization;
      if (!plan) throw Error("Prépare d’abord un plan Smart Organizer.");
      return {
        id: plan.id,
        catalogCurrent:
          orgSame(plan.snapshot.collections, state.collections) && orgSame(plan.snapshot.tags, state.tags),
        operations: plan.operations.length,
      };
    }
    default:
      throw Error("Lecture non autorisée.");
  }
}

function agentPlanSummary(plan) {
  if (!plan) throw Error("Prépare d’abord un plan Smart Organizer.");
  return { id: plan.id, operations: plan.operations.length, summary: plan.summary };
}

function agentStage(state, affected, name, args) {
  const { id, title, collectionId, parentId, tagId, targetId } = args;
  switch (name) {
    case "create_collection":
      return stageCollection(state, { name: args.name, parentId });
    case "rename_collection":
      return stageCollection(state, { name: args.name }, id);
    case "move_collection":
      return stageCollection(state, { parentId }, id);
    case "create_tag":
      return saveTagRecord(state, { name: args.name });
    case "rename_tag":
      return saveTagRecord(state, { name: args.name }, id);
    case "merge_tags":
      return stageOrganization(state, affected, { type: "MERGE_TAGS", source: id, target: targetId });
    case "assign_tag":
      return agentPlacement(state, affected, id, { addTags: [tagId] }, ["tagIds"]);
    case "remove_tag":
      return agentPlacement(state, affected, id, { removeTags: [tagId] }, ["tagIds"]);
    case "archive_resource": {
      const r = agentRequire(state.resources, id);
      if (r.status === "ARCHIVED") throw Error("Cette fiche est déjà archivée.");
      return stageResources(state, affected, [id], { status: "ARCHIVED" });
    }
    case "restore_resource": {
      if (agentRequire(state.resources, id).status !== "ARCHIVED")
        throw Error("Cette fiche est déjà active.");
      return stageResources(state, affected, [id], { restore: true });
    }
    case "update_resource": {
      if (!title && !collectionId) throw Error("Précise le titre ou la collection.");
      const r = agentRequire(state.resources, id);
      if (collectionId) agentPlacement(state, affected, id, { collectionId }, ["collectionId"]);
      if (title) {
        r.title = title.trim();
        r.manuallyEditedFields = [...new Set([...(r.manuallyEditedFields || []), "title"])];
        affected.add(r);
      }
      return;
    }
    default:
      throw Error("Écriture non autorisée.");
  }
}

function agentPlacement(state, affected, id, changes, fields) {
  stageResources(state, affected, [id], changes);
  const card = agentRequire(state.resources, id);
  card.manuallyEditedFields = [...new Set([...(card.manuallyEditedFields || []), ...fields])];
}
