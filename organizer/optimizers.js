const compactName = (name) => normalizedName(name).replace(/\s/g, "");
const labelWords = (name) => orgWords(name.replace(/([a-z])([A-Z])/g, "$1 $2"));
const genericTag = (name) => /^(web|other|autre|divers|article|general|général|lien|misc|test)$/i.test(name);
function optimizeCatalog(s, options, propose, selected) {
  const issues = { collections: [], tags: [] },
    candidates = [];
  const members = Map.groupBy(s.resources, (r) => r.collectionId);
  const usage = new Map(s.tags.map((t) => [t.id, []]));
  for (const r of s.resources) for (const id of r.tagIds) usage.get(id)?.push(r);
  const collections = orgIndex(s.collections),
    tags = orgIndex(s.tags);
  const profile = (items, exclude) =>
    new Set(
      items.slice(0, 30).flatMap((r) => [...orgWords(r.title), ...r.tagIds.filter((id) => id !== exclude)]),
    );
  const created = new Set();
  const byParent = Map.groupBy(s.collections, (c) => c.parentId);
  for (const kind of ["collections", "tags"]) {
    const isTag = kind === "tags",
      previous = new Map();
    for (const entry of s[kind]) {
      const items = (isTag ? usage : members).get(entry.id) || [];
      const children = isTag ? [] : byParent.get(entry.id) || [];
      const words = labelWords(entry.name),
        topics = profile(items, entry.id);
      const issue = (reason) => issues[kind].push({ entry, reason, count: items.length });
      if (!items.length && !children.length)
        issue(isTag ? "Inutilisé" : entry.parentId ? "Sous-collection vide" : "Vide");
      if (!isTag && items.length > 100) issue("Plus de 100 fiches");
      if (isTag && genericTag(entry.name)) issue("Tag générique");
      if (
        items.length >= 4 &&
        !dice(profile(items.slice(0, 2), entry.id), profile(items.slice(-2), entry.id))
      )
        issue("Sujets potentiellement dispersés");
      if (!selected && isTag && !genericTag(entry.name) && items.length >= 3) {
        const parent = items[0].collectionId;
        if (
          items.every((r) => r.collectionId === parent) &&
          (!parent || collections.has(parent)) &&
          !s.collections.some((c) => compactName(c.name) === compactName(entry.name))
        ) {
          propose(
            "CREATE_COLLECTION",
            parent || null,
            entry.name,
            items.length + " fiches partagent ce tag dans le même classement",
          );
          created.add(entry.name);
        }
      }
      const spaced = cleanName(entry.name.replace(/([a-z])([A-Z][a-z])/g, "$1 $2"));
      if (
        !selected &&
        !isTag &&
        spaced !== entry.name &&
        !s.collections.some(
          (c) => c.parentId === entry.parentId && normalizedName(c.name) === normalizedName(spaced),
        )
      )
        propose("RENAME_COLLECTION", entry.id, spaced, "Uniformiser les espaces");
      const keys = [...new Set([compactName(entry.name), ...words, ...[...topics].slice(0, 5)])];
      const current = { entry, items, topics, words, children };
      const peers = new Set(keys.flatMap((k) => previous.get(k) || []));
      for (const k of keys) previous.set(k, [current, ...(previous.get(k) || []).slice(0, 7)]);
      for (const peer of peers) {
        const other = peer.entry;
        const same = compactName(entry.name) === compactName(other.name);
        const overlap = dice(topics, peer.topics);
        const related = shared(words, peer.words).length > 0;
        if (!same && !related && !(overlap > 0.6 && topics.size >= 2)) continue;
        const reason =
          (same ? "Variantes du même nom" : related ? "Noms proches" : "Sujets proches") + " · " + other.name;
        issue(reason);
        if (selected) continue;
        if (
          same &&
          (isTag || (overlap > 0.65 && topics.size >= 2 && !children.length && !peer.children.length))
        ) {
          propose(isTag ? "MERGE_TAGS" : "MERGE_COLLECTIONS", entry.id, other.id, reason, 0.9);
        } else {
          if (
            !isTag &&
            related &&
            words.size > peer.words.size &&
            shared(words, peer.words).length === peer.words.size &&
            entry.parentId === other.parentId
          )
            propose("MOVE_COLLECTION", entry.id, other.id, "Sujet plus spécifique que " + other.name);
          if (candidates.length < 40) candidates.push({ kind, items: [{ entry, items, children }, peer] });
        }
      }
    }
  }
  const labels = new Map(
    [...s.collections, ...s.tags].map((x) => [x.name, [...labelWords(x.name)].join(" ")]),
  );
  for (const r of s.resources) {
    if (selected && !selected.has(r.id)) continue;
    const a = r.analysis,
      hints = [r.title, ...r.concepts, a?.mainSubject].join(" ");
    const terms = [...labelWords(hints)].join(" ");
    const matches = (name) => labels.get(name) && (" " + terms + " ").includes(" " + labels.get(name) + " ");
    const target =
      collections.get(a?.suggestedCollection?.existingCollectionId) ||
      s.collections.filter((c) => matches(c.name)).sort((x, y) => y.name.length - x.name.length)[0];
    if (target && target.id !== r.collectionId && r.decisions.collection !== "rejected") {
      const reason =
        a?.suggestedCollection?.existingCollectionId === target.id
          ? a.suggestedCollection.reason
          : "Sujet du titre · " + target.name;
      if (r.collectionId && options.preserveClasses)
        issues.collections.push({
          entry: { name: r.title },
          reason: "Classement à vérifier · " + reason,
          count: 1,
        });
      else propose("MOVE_RESOURCE", r.id, target.id, reason);
    }
    const path = a?.suggestedCollection?.proposedPath;
    let parent = null,
      name;
    for (const segment of path || []) {
      const found = s.collections.find(
        (c) => c.parentId === parent && normalizedName(c.name) === normalizedName(segment),
      );
      if (!found) {
        name = segment;
        break;
      }
      parent = found.id;
    }
    if (
      !target &&
      !r.collectionId &&
      name &&
      !created.has(name) &&
      !s.collections.some((c) => compactName(c.name) === compactName(name)) &&
      r.decisions.collection !== "rejected"
    ) {
      propose("CREATE_COLLECTION", parent, name, a.suggestedCollection.reason);
      created.add(name);
    }
    if (r.decisions.tags !== "rejected") {
      const tag = s.tags.find(
        (t) =>
          !genericTag(t.name) &&
          !r.tagIds.includes(t.id) &&
          (matches(t.name) || a?.tags?.some((n) => compactName(n) === compactName(t.name))),
      );
      if (tag) propose("ASSIGN_TAG", r.id, tag.id, "Terme du titre ou de l’analyse · " + tag.name);
    }
    if (!options.preserveTags)
      for (const id of r.tagIds) {
        if (genericTag(tags.get(id)?.name)) propose("REMOVE_TAG", r.id, id, "Tag générique à vérifier", 0.5);
      }
    if (
      r.type === "OTHER" &&
      a?.resourceType &&
      a.resourceType !== "OTHER" &&
      r.decisions.type !== "rejected"
    )
      propose("UPDATE_RESOURCE_CLASSIFICATION", r.id, a.resourceType, "Type proposé par l’analyse valide");
    if (!r.summary && a?.summary && r.decisions.summary !== "rejected")
      propose("ADD_SUMMARY", r.id, a.summary, "Résumé manquant · analyse valide");
  }
  return { issues, candidates };
}
