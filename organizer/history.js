const orgHistoryKey = "org:history";
const orgHistory = async () => (await chrome.storage.local.get(orgHistoryKey))[orgHistoryKey] || [];
function orgLog(state, plan, ops, error, changes = []) {
  const record = {
    id: orgId(),
    planId: plan.id,
    date: Date.now(),
    result: error ? "FAILED" : "APPLIED",
    approved: ops.map(({ id, type, source, target }) => ({
      id,
      type,
      source,
      target: type === "ADD_SUMMARY" ? undefined : target,
    })),
    error,
    changes,
  };
  state.writes[orgHistoryKey] = [record, ...(state.entries[orgHistoryKey] || [])].slice(0, 20);
  return record;
}
async function orgDiff(before, state, affected, updatedAt) {
  const changes = await Promise.all(
    [...affected].map(async (r) => {
      const old = before.resources.get(r.id);
      const fields = orgFields.filter((k) => !orgSame(old[k], r[k]));
      return {
        kind: "resources",
        id: r.id,
        after: await orgHash({ ...r, updatedAt }),
        fields,
        prior: Object.fromEntries(fields.map((k) => [k, old[k]])),
      };
    }),
  );
  for (const kind of ["tags", "collections"]) {
    const next = orgIndex(state[kind]),
      prev = before[kind];
    for (const id of new Set([...prev.keys(), ...next.keys()])) {
      if (!orgSame(prev.get(id), next.get(id)))
        changes.push({
          kind,
          id,
          prior: prev.get(id) || null,
          after: next.has(id) ? await orgHash(next.get(id)) : null,
        });
    }
  }
  return changes;
}
function undoOrganization(id) {
  return mutateLibrary(async (state, affected) => {
    const history = state.entries[orgHistoryKey] || [];
    const record = requireItem(history, id);
    if (!record.changes.length) throw Error("Aucune modification réversible.");
    const remaining = [];
    // Catalog changes form one dependency group. Restore only if every touched node is unchanged.
    const catalog = record.changes.filter((x) => x.kind !== "resources");
    const trial = { collections: [...state.collections], tags: [...state.tags] };
    try {
      for (const x of catalog) {
        const current = trial[x.kind].find((v) => v.id === x.id);
        if ((current ? await orgHash(current) : null) !== x.after) throw Error();
        if (!x.prior && state.resources.some((r) => r.collectionId === x.id || r.tagIds?.includes(x.id)))
          throw Error();
        trial[x.kind] = trial[x.kind].filter((v) => v.id !== x.id);
        if (x.prior) trial[x.kind].push(x.prior);
      }
      for (const c of trial.collections) validateCollection(trial.collections, c);
      if (new Set(trial.tags.map((t) => normalizedName(t.name))).size !== trial.tags.length) throw Error();
      Object.assign(state, trial);
    } catch {
      remaining.push(...catalog);
    }
    const cards = orgIndex(state.resources);
    for (const x of record.changes.filter((c) => c.kind === "resources")) {
      const r = cards.get(x.id);
      if (
        !r ||
        (await orgHash(r)) !== x.after ||
        x.fields.some((k) => !orgFields.includes(k)) ||
        (x.prior.collectionId && !state.collections.some((c) => c.id === x.prior.collectionId)) ||
        x.prior.tagIds?.some((t) => !state.tags.some((v) => v.id === t)) ||
        (x.prior.duplicateOf && !cards.has(x.prior.duplicateOf))
      ) {
        remaining.push(x);
        continue;
      }
      for (const key of x.fields) {
        if (x.prior[key] === undefined) delete r[key];
        else r[key] = x.prior[key];
      }
      affected.add(r);
    }
    record.changes = remaining;
    record.result = remaining.length ? "PARTIAL" : "UNDONE";
    record.undoDate = Date.now();
    state.writes[orgHistoryKey] = history;
    return remaining.length;
  });
}
