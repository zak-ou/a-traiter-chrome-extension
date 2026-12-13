function canonicalLink(link) {
  if (!isWebLink(link)) return null;
  const u = new URL(link);
  if (!/^#(?:!|\/)|[=?]/.test(u.hash)) u.hash = "";
  for (const key of [...u.searchParams.keys()]) {
    if (/^(utm_(source|medium|campaign|term|content|id)|gclid|fbclid|msclkid)$/i.test(key))
      u.searchParams.delete(key);
  }
  u.pathname = u.pathname.replace(/\/+$/, "") || "/";
  return u.href;
}

const orgWords = (text) =>
  new Set(
    normalizedName(text)
      .match(/[\p{L}\d][\p{L}\d+#]{1,}/gu)
      ?.filter(
        (w) =>
          ![
            "the",
            "and",
            "for",
            "les",
            "des",
            "une",
            "sur",
            "pour",
            "avec",
            "de",
            "la",
            "le",
            "du",
            "en",
            "to",
            "of",
            "guide",
            "article",
            "tutorial",
            "documentation",
            "introduction",
          ].includes(w),
      ) || [],
  );
const shared = (a, b) => [...a].filter((v) => b.has(v));
const dice = (a, b) => (2 * shared(a, b).length) / (a.size + b.size || 1);

function exactGroups(resources) {
  const groups = [];
  for (const [matchType, key, reason] of [
    ["EXACT_URL", (r) => canonicalLink(r.link), "Même URL canonique"],
    ["EXACT_CONTENT", (r) => r.contentHash, "Contenu identique (SHA-256)"],
  ]) {
    for (const [value, items] of Map.groupBy(resources, key))
      if (value && items.length > 1) groups.push({ matchType, items, reason, similarityScore: 1 });
  }
  return groups;
}

function localRelation(a, b, common, score) {
  const tech = shared(a.tech, b.tech);
  const sameDomain = a.domain && a.domain === b.domain;
  const type = tech.length
    ? "SAME_TECHNOLOGY"
    : score >= 0.8
      ? "SAME_TOPIC"
      : common.length >= 2
        ? "RELATED_TOPIC"
        : sameDomain
          ? "SAME_DOMAIN"
          : null;
  if (!type) return null;
  return {
    source: a.id,
    target: b.id,
    type,
    confidence: Math.min(0.95, score + 0.1),
    reason: [...new Set([...common, ...tech, type === "SAME_DOMAIN" ? a.domain : ""])]
      .filter(Boolean)
      .join(", "),
  };
}

// Bounded inverted lists keep common topics from generating quadratic pair counts.
async function detectPairs(snapshot, options, signal, progress) {
  const groups = options.duplicates ? exactGroups(snapshot.resources) : [];
  const relationships = [],
    candidates = [],
    index = new Map();
  let n = 0;
  for (const r of snapshot.resources) {
    if (n++ % options.batch === 0) {
      signal.throwIfAborted();
      progress(n, snapshot.resources.length);
      await orgPause();
    }
    const a = {
      ...r,
      canonical: canonicalLink(r.link),
      headline: orgWords(r.title),
      tech: new Set(r.analysis?.technologies || []),
      body: orgWords(
        [r.description, r.summary || r.analysis?.shortSummary, ...r.concepts].join(" ").slice(0, 1200),
      ),
    };
    const keys = [...new Set([...a.headline, ...a.tech, ...a.body])].slice(0, 16);
    const nearby = new Set();
    for (const k of keys.sort((x, y) => (index.get(x)?.length || 0) - (index.get(y)?.length || 0))) {
      const bucket = index.get(k) || [];
      for (const b of bucket) if (nearby.size < 32) nearby.add(b);
      index.set(k, [a, ...bucket.slice(0, 11)]);
    }
    let count = 0;
    for (const b of nearby) {
      const common = shared(a.headline, b.headline);
      const body = dice(a.body, b.body);
      if (
        !common.length &&
        !(body > 0.55 && shared(a.body, b.body).length >= 3) &&
        !shared(a.tech, b.tech).length
      )
        continue;
      const score = Math.min(
        0.99,
        0.78 * dice(a.headline, b.headline) +
          0.18 * body +
          0.06 * dice(new Set(a.tagIds), new Set(b.tagIds)) +
          (a.domain && a.domain === b.domain ? 0.04 : 0) +
          (a.collectionId && a.collectionId === b.collectionId ? 0.04 : 0),
      );
      const evidence = common.length ? common : shared(a.body, b.body).slice(0, 5);
      const relation = localRelation(a, b, evidence, score);
      if (relation) relationships.push(relation);
      if (
        options.duplicates &&
        score >= options.threshold / 100 &&
        (!a.canonical || a.canonical !== b.canonical) &&
        !(a.contentHash && a.contentHash === b.contentHash)
      )
        groups.push({
          matchType: "SIMILAR",
          items: [r, b],
          similarityScore: score,
          reason: "Termes communs · " + evidence.join(", "),
        });
      if (score >= 0.32 && score < 0.85 && a.publicPage && b.publicPage && candidates.length < 60)
        candidates.push({ kind: "resources", items: [a, b] });
      if (++count === 4) break;
    }
  }
  for (let i = 0; i < groups.length; i += options.batch) {
    signal.throwIfAborted();
    await Promise.all(
      groups.slice(i, i + options.batch).map(async (g) => {
        g.groupId = await orgHash([
          g.matchType,
          g.items.map((r) => [r.id, snapshot.versions.get(r.id)]).sort(),
        ]);
        const ids = new Set(g.items.map((r) => r.id));
        g.decision =
          snapshot.reviews[g.groupId] ||
          (g.items.some((r) => ids.has(r.duplicateOf)) ? "Doublon confirmé" : null);
      }),
    );
  }
  return { groups, relationships, candidates };
}
