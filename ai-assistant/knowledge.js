const knowledgeLimit = 5;
const knowledgeStopWords = new Set([
  "mes",
  "des",
  "les",
  "une",
  "sur",
  "pour",
  "avec",
  "the",
  "and",
  "for",
  "dans",
  "liens",
]);
const knowledgeTokens = (text) =>
  [...new Set(textTokens(searchText(text)))].filter(
    (word) => word.length > 2 && !knowledgeStopWords.has(word),
  );

function publicKnowledgeResource(card) {
  return agentPublic(card) && card.type !== "NOTE" && !card.privatePage;
}

async function retrieveKnowledge(args, context) {
  context.signal.throwIfAborted();
  const entries = await chrome.storage.local.get(null);
  const state = await readLibrary(entries);
  const requested = args.ids || [];
  const scope = requested.length
    ? requested
    : !args.collectionId && context.selection.length
      ? context.selection
      : !args.query && !args.collectionId
        ? context.previousResources
        : [];
  const publicCards = state.resources.filter(publicKnowledgeResource);
  if (args.collectionId) agentRequire(state.collections, args.collectionId);
  const previous = new Map(scope.map((id, i) => [id, i]));
  const candidates = publicCards.filter((r) => !scope.length || previous.has(r.id));
  const usable = [];
  for (let i = 0; i < candidates.length; i++) {
    if (i % 64 === 0) {
      context.signal.throwIfAborted();
      await orgPause();
    }
    const card = candidates[i];
    const record = entries[analysisPrefix + card.id]?.result;
    const valid =
      record?.promptVersion === analysisPromptVersion &&
      record.sourceFingerprint ===
        (await analysisHash([analysisMetadata(card), card.extractedContent || ""]));
    const analysis = valid ? record.analysis : null;
    const concepts = [
      ...(card.keyConcepts || []),
      ...(analysis?.keyConcepts || []).map((c) => c.name),
      ...(analysis?.technologies || []),
      analysis?.mainSubject,
    ]
      .filter(Boolean)
      .slice(0, 30);
    usable.push({
      ...card,
      note: "",
      summary: card.summary || analysis?.summary || "",
      keyConcepts: [...new Set(concepts)],
      knowledgeAnalysis: analysis,
    });
  }
  const searchable = { ...state, resources: usable };
  const query = args.query || "";
  const terms = knowledgeTokens(query);
  const lexical = searchResources(query, {
    state: searchable,
    filters: { collectionId: args.collectionId, includeDescendants: true },
  });
  const allowed = new Set(
    args.collectionId
      ? [args.collectionId, ...descendantsOf(state.collections, args.collectionId).map((c) => c.id)]
      : [],
  );
  const ranks = new Map(lexical.map(({ card, score }) => [card.id, score]));
  const scored = usable
    .filter((card) => !allowed.size || allowed.has(card.collectionId))
    .map((card) => {
      const concepts = new Set(knowledgeTokens(card.keyConcepts.join(" ")));
      const excerpt = new Set(knowledgeTokens((card.extractedContent || "").slice(0, 3600)));
      const semantic = terms.reduce(
        (score, t) => score + (concepts.has(t) ? 4 : 0) + (excerpt.has(t) ? 1 : 0),
        0,
      );
      return { card, score: (ranks.get(card.id) || 0) + semantic };
    })
    .filter((x) => !terms.length || x.score > 0)
    .sort((a, b) =>
      scope.length && !query
        ? previous.get(a.card.id) - previous.get(b.card.id)
        : b.score - a.score || b.card.createdAt - a.card.createdAt,
    );
  const limit = Math.min(args.limit || knowledgeLimit, knowledgeLimit);
  const settings = entries["ai:settings"] || {};
  const resources = scored.slice(0, limit).map(({ card }) => {
    const max = context.detail === "short" ? 140 : context.detail === "detailed" ? 350 : 240;
    const clean = (value, n = max) => cleanAnalysisText(value, n);
    const excerpt = settings.allowPageContent ? clean(card.extractedContent, 220) : "";
    const summary = clean(card.summary);
    const source = {
      id: card.id,
      title: clean(card.title, 110),
      domain: getDomain(card.link),
      basis: excerpt ? "EXTRAIT" : summary ? "RÉSUMÉ ENREGISTRÉ" : "MÉTADONNÉES",
      summary,
      excerpt,
      description: clean(card.description, 110),
      concepts: card.keyConcepts.slice(0, 5).map((c) => clean(c, 36)),
      difficulty: card.difficulty || card.knowledgeAnalysis?.difficulty || null,
      type: card.type,
    };
    return source;
  });
  if (resources.length) {
    const next = new Map(
      resources.slice(0, context.evidence.size ? 3 : knowledgeLimit).map((source) => [source.id, source]),
    );
    for (const [id, source] of context.evidence) {
      if (next.size >= knowledgeLimit) break;
      if (!next.has(id)) next.set(id, source);
    }
    for (const source of resources) {
      if (next.size >= knowledgeLimit) break;
      if (!next.has(source.id)) next.set(source.id, source);
    }
    context.evidence = next;
  }
  const missing = scope.filter((id) => !usable.some((card) => card.id === id)).length;
  return {
    total: scored.length,
    missing,
    resources,
    recommendations: context.recommendations
      ? knowledgeRecommendations(scored.slice(0, 12).map((x) => x.card))
      : [],
  };
}

function knowledgeRecommendations(cards) {
  const hints = [];
  const missing = cards.filter((card) => !card.summary).length;
  const folders = new Set(cards.map((card) => card.collectionId).filter(Boolean));
  if (missing)
    hints.push(
      missing + " lien(s) de cet échantillon sans résumé. Une analyse peut compléter les fiches accessibles.",
    );
  if (folders.size > 1)
    hints.push("Les liens de cet échantillon sont répartis entre " + folders.size + " collections.");
  const concepts = cards.flatMap((card) => [...new Set(card.keyConcepts)]);
  const common = Object.entries(orgCounts(concepts, (c) => c))
    .filter(([, n]) => n > 1)
    .sort((a, b) => b[1] - a[1])[0];
  if (common) hints.push("Concept partagé · " + cleanAnalysisText(common[0], 60));
  return hints;
}

function resolveKnowledgeCitations(decision, evidence) {
  if (!decision.sourceIds?.length) return [];
  if (decision.sourceIds.some((id) => !evidence.has(id)))
    throw Error("La réponse cite une source absente des résultats.");
  return decision.sourceIds.map((id) => {
    const source = evidence.get(id);
    return { id, title: source.title, basis: source.basis };
  });
}
