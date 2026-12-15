function stageOrganization(state, affected, op) {
  const { source, target, type } = op;
  switch (type) {
    case "MOVE_RESOURCE":
      return stageResources(state, affected, [source], { collectionId: target });
    case "ASSIGN_TAG":
      return stageResources(state, affected, [source], { addTags: [target] });
    case "REMOVE_TAG":
      return stageResources(state, affected, [source], { removeTags: [target] });
    case "CREATE_COLLECTION":
      return stageCollection(state, { name: target, parentId: source });
    case "CREATE_COLLECTION_WITH_RESOURCES": {
      const collectionId = stageCollectionPath(state, [...(op.parentPath || []), target]);
      return stageResources(state, affected, op.resourceIds, { collectionId });
    }
    case "RENAME_COLLECTION":
      return stageCollection(state, { name: target }, source);
    case "MOVE_COLLECTION":
      return stageCollection(state, { parentId: target }, source);
    case "MERGE_COLLECTIONS":
    case "MERGE_TAGS": {
      const tags = type === "MERGE_TAGS";
      const items = tags ? state.tags : state.collections;
      const from = requireItem(items, source),
        to = requireItem(items, target);
      const description = [...new Set([to.description, from.description].filter(Boolean))].join("\n");
      if (tags) stageTagMerge(state, affected, source, target);
      else transferCollection(state, affected, source, { resourceTarget: target, childTarget: target });
      to.description = description;
      to.updatedAt = Date.now();
      return;
    }
    case "MARK_DUPLICATE":
    case "UPDATE_RESOURCE_CLASSIFICATION":
    case "ADD_SUMMARY": {
      const card = requireItem(state.resources, source);
      if (
        type === "MARK_DUPLICATE" &&
        (requireItem(state.resources, target).duplicateOf ||
          state.resources.some((r) => r.duplicateOf === source))
      )
        throw Error("Fiche principale incompatible.");
      card[
        { MARK_DUPLICATE: "duplicateOf", UPDATE_RESOURCE_CLASSIFICATION: "type", ADD_SUMMARY: "summary" }[
          type
        ]
      ] = target;
      affected.add(card);
      return;
    }
    default:
      throw Error("Opération interdite.");
  }
}

async function applyOrganization(plan) {
  const ops = structuredClone(plan.acceptedOperations);
  if (!ops.length) throw Error("Aucune suggestion acceptée.");
  const result = await mutateLibrary(async (state, affected, updatedAt) => {
    try {
      const settings = state.entries["org:settings"];
      if (
        settings &&
        (settings.preserveClasses !== plan.options.preserveClasses ||
          settings.preserveTags !== plan.options.preserveTags)
      )
        throw Error("Protections modifiées. Relance l’analyse.");
      if (settings?.enabled === false || !orgSame(ops, plan.acceptedOperations))
        throw Error("Validation expirée.");
      validateOperations(plan, state, plan.acceptedOperations);
      const before = Object.fromEntries(
        ["collections", "tags", "resources"].map((k) => [k, orgIndex(state[k])]),
      );
      const trial = structuredClone({
        collections: state.collections,
        tags: state.tags,
        resources: state.resources,
      });
      const touched = new Set();
      for (const op of ops) stageOrganization(trial, touched, op);
      await checkVersions(plan, state, touched, ops);
      const changes = await orgDiff(before, trial, touched, updatedAt);
      if (!orgSame(ops, plan.acceptedOperations)) throw Error("Choix modifiés.");
      Object.assign(state, trial);
      for (const r of touched) affected.add(r);
      return orgLog(state, plan, ops, null, changes);
    } catch (error) {
      return orgLog(state, plan, ops, error.message);
    }
  });
  if (result.error) throw Error(result.error);
  plan.status = "APPLIED";
  return result;
}
