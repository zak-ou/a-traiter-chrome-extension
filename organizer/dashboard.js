(() => {
  const el = (id) => document.getElementById(id);
  const dialog = el("organizer"),
    out = el("org-results"),
    status = el("org-status");
  let showReviewed = false;
  const tabs = [
    "Vue d’ensemble",
    "Doublons",
    "Collections",
    "Tags",
    "À organiser",
    "Relations",
    "Suggestions",
    "Historique",
    "Paramètres",
  ];
  let plan,
    settings,
    page = 0,
    tab = 0,
    controller,
    busy = false,
    history = [],
    captures = [];
  const picked = new Set(),
    selected = new Set();
  let classificationIds = null;
  function node(parent, tag, text = "") {
    const x = document.createElement(tag);
    x.textContent = text;
    parent.append(x);
    return x;
  }
  function button(parent, label, action) {
    const b = node(parent, "button", label);
    b.onclick = async () => {
      if (busy) return;
      try {
        await action();
      } catch (e) {
        status.textContent = e.message;
      }
    };
    return b;
  }
  function checkbox(parent, label, checked, change) {
    const line = node(parent, "label");
    line.className = "check";
    const x = node(line, "input");
    x.type = "checkbox";
    x.checked = checked;
    x.onchange = () => change(x.checked);
    line.append(" " + label);
    return x;
  }
  function select(parent, items, current, change) {
    const x = node(parent, "select");
    x.setAttribute("aria-label", "Nouvelle valeur");
    for (const [id, name] of items) x.add(new Option(name, id));
    x.value = current;
    x.onchange = () => change(x.value);
  }
  function list(items, render) {
    if (!items.length) node(out, "p", "Aucun élément dans cette rubrique.");
    page = Math.min(page, Math.max(0, Math.ceil(items.length / 20) - 1));
    if (items.length > 20) {
      button(out, "Précédent", () => {
        page--;
        draw();
      }).disabled = !page;
      node(out, "span", page + 1 + " / " + Math.ceil(items.length / 20));
      button(out, "Suivant", () => {
        page++;
        draw();
      }).disabled = (page + 1) * 20 >= items.length;
    }
    for (const item of items.slice(page * 20, page * 20 + 20)) render(node(out, "article"), item);
  }
  function go(i) {
    tab = i;
    page = 0;
    draw();
    dialog.scrollTop = 0;
  }
  function preferences() {
    node(
      out,
      "p",
      "L’approbation est toujours obligatoire. Analyse locale par défaut. L’option IA envoie à Groq les titres, noms de tags et collections des candidats, avec les champs cochés. Les pages détectées comme privées sont exclues. Vérifie les données sensibles.",
    );
    const draft = { ...settings };
    for (const [key, label] of Object.entries({
      enabled: "Activer Smart Organizer",
      duplicates: "Détecter les doublons",
      preserveClasses: "Protéger les classements existants",
      preserveTags: "Protéger les tags existants",
      afterCapture: "Analyser localement les nouvelles captures (classement et tags uniquement)",
      ai: "Comparer les cas ambigus avec Groq (5 appels maximum)",
      descriptions: "Inclure les descriptions",
      summaries: "Inclure les résumés",
      notes: "Inclure les notes personnelles dans les comparaisons IA (texte privé envoyé à Groq)",
    }))
      checkbox(node(out, "div"), label, draft[key], (v) => (draft[key] = v));
    for (const [key, label, min, max] of [
      ["batch", "Taille des lots", 4, 500],
      ["threshold", "Similarité minimum (%)", 30, 100],
    ]) {
      const input = node(node(out, "label", label), "input");
      Object.assign(input, { type: "number", min, max, value: draft[key] });
      input.oninput = () => (draft[key] = input.valueAsNumber);
    }
    button(out, "Enregistrer", async () => {
      if (
        [...out.querySelectorAll("input")].some(
          (x) => !x.reportValidity() || (x.type === "number" && !x.value),
        )
      )
        return;
      await chrome.storage.local.set({ "org:settings": draft });
      settings = draft;
      plan = null;
      status.textContent = "Paramètres enregistrés. Lance une nouvelle analyse.";
      go(classificationIds ? 6 : 0);
    });
  }
  async function analyze(ids) {
    if (busy) return;
    if (!settings.enabled) {
      go(8);
      return;
    }
    if (
      !classificationIds && settings.ai &&
      !confirm(
        "Envoyer à Groq les titres et libellés des candidats" +
          (settings.notes ? " et des extraits de notes personnelles" : "") +
          (settings.descriptions ? " et descriptions" : "") +
          (settings.summaries ? " et résumés" : "") +
          " ?",
      )
    )
      return;
    controller = new AbortController();
    busy = true;
    el("org-start").disabled = true;
    el("org-stop").hidden = false;
    try {
      const progress = msg => (status.textContent = msg);
      plan = classificationIds
        ? await planSelectedCollections(settings, classificationIds, controller.signal, progress)
        : await analyzeOrganizer(settings, controller.signal, progress, ids);
      selected.clear();
      picked.clear();
      status.textContent = plan.warning || (classificationIds
        ? plan.operations.length
          ? "Examine le classement, accepte les suggestions, puis applique les changements approuvés."
          : "Aucun déplacement proposé. Vérifie le classement actuel et la protection des collections dans les paramètres."
        : "Analyse terminée. Aucun changement appliqué.");
      go(classificationIds || ids ? 6 : 0);
    } catch (e) {
      status.textContent = controller.signal.aborted ? "Analyse annulée." : e.message;
    } finally {
      busy = false;
      controller = null;
      el("org-start").disabled = false;
      el("org-stop").hidden = true;
    }
  }
  const names = {
    MOVE_RESOURCE: "Déplacer la fiche",
    ASSIGN_TAG: "Ajouter le tag",
    REMOVE_TAG: "Retirer le tag",
    CREATE_COLLECTION: "Créer la collection",
    CREATE_COLLECTION_WITH_RESOURCES: "Créer la collection et y ranger les fiches",
    MOVE_COLLECTION: "Déplacer la collection",
    RENAME_COLLECTION: "Renommer",
    MERGE_COLLECTIONS: "Fusionner les collections",
    MERGE_TAGS: "Fusionner les tags",
    ADD_SUMMARY: "Ajouter le résumé",
    MARK_DUPLICATE: "Marquer comme doublon de",
    UPDATE_RESOURCE_CLASSIFICATION: "Classer la fiche",
  };
  function draw() {
    out.replaceChildren();
    [...el("org-nav").children].forEach((b, i) => b.setAttribute("aria-pressed", i === tab));
    if (tab === 8) return preferences();
    if (tab === 7)
      return list(history, (row, h) => {
        node(
          row,
          "strong",
          new Date(h.date).toLocaleString() +
            " · " +
            ({APPLIED:"Appliqué",FAILED:"Échec",UNDONE:"Annulé",PARTIAL:"Annulation partielle"})[h.result] +
            " · " +
            h.approved.length +
            (h.approved.length===1?" opération approuvée":" opérations approuvées"),
        );
        if (h.error) node(row, "p", h.error);
        const details = node(row, "details");
        node(details, "summary", "Détails du plan");
        node(
          details,
          "pre",
          h.planId +
            "\n" +
            h.approved
              .map((x) => names[x.type] + " · " + (x.source || "") + " → " + (x.target || ""))
              .join("\n"),
        );
        if (h.changes.length)
          button(row, "Annuler les changements compatibles", async () => {
            busy = true;
            try {
              const n = await undoOrganization(h.id);
              status.textContent = n
                ? n + " éléments conservés (modifiés, utilisés ou dépendances absentes)."
                : "Annulation terminée.";
              history = await orgHistory();
              plan = null;
              draw();
            } finally {
              busy = false;
            }
          });
      });
    if (!settings.enabled) {
      node(out, "p", "Smart Organizer désactivé. Ouvre les paramètres pour le réactiver.");
      return;
    }
    if (!plan) {
      node(
        out,
        "p",
        classificationIds ? "Analyse la sélection pour voir les collections et les déplacements proposés."
          : "Lance une analyse pour examiner les doublons, les fiches à classer et les changements proposés.",
      );
      if (captures.length)
        node(
          out,
          "p",
          "Dernières captures · " +
            captures.filter((c) => c.unclassified).length +
            " sans collection · " +
            captures.filter((c) => c.tags.length).length +
            " avec tags suggérés.",
        );
      return;
    }
    const s = plan.snapshot,
      cards = orgIndex(s.resources),
      tags = orgIndex(s.tags);
    const path = (id, items = s.collections) =>
      pathTo(items, id)
        .map((c) => c.name)
        .join(" / ") || "Sans collection";
    const tagNames = (r) => r.tagIds.map((id) => tags.get(id)?.name).join(", ") || "Sans tags";
    const pair = (row, a, b) => {
      const grid = node(row, "div");
      grid.className = "org-columns";
      for (const text of [a, b]) node(grid, "pre", text);
    };
    function explain(op) {
      if (op.type === "CREATE_COLLECTION_WITH_RESOURCES") {
        return [op.resourceIds.map(id => {
          const card = cards.get(id);
          return card.title + " · " + path(card.collectionId);
        }).join("\n"), names[op.type] + " → " + [...(op.parentPath || []), op.target].join(" / ")];
      }
      const r = cards.get(op.source);
      const isTag = op.type.includes("TAG");
      const start = r
        ? r.title +
          " · " +
          (isTag ? tagNames(r) : op.type === "UPDATE_RESOURCE_CLASSIFICATION" ? r.type : path(r.collectionId))
        : op.source
          ? isTag
            ? tags.get(op.source)?.name
            : path(op.source)
          : "Racine";
      const end = isTag
        ? tags.get(op.target)?.name
        : op.type === "MARK_DUPLICATE"
          ? cards.get(op.target)?.title
          : ["MOVE_RESOURCE", "MOVE_COLLECTION", "MERGE_COLLECTIONS"].includes(op.type)
            ? path(op.target)
            : op.target;
      return [start, names[op.type] + " → " + end];
    }
    if (tab === 0) {
      node(
        out,
        "p",
        new Date(plan.createdAt).toLocaleString() +
          " · Local " +
          Math.round(plan.localMs) +
          " ms · IA " +
          Math.round(plan.apiMs) +
          " ms",
      );
      const stats = node(out, "div");
      stats.className = "org-columns";
      for (const [label, n] of Object.entries(s.statistics))
        node(stats, "div", n + " · " + label).className = "org-stat";
      node(
        out,
        "p",
        "Les catégories se chevauchent. " +
          s.resources.filter((r) => r.needs.length).length +
          " fiches distinctes à examiner.",
      );
      button(out, plan.groups.filter((g) => !g.decision).length + " groupes à vérifier", () => go(1));
      button(out, plan.operations.length + " suggestions", () => go(6));
      for (const [title, counts] of [
        ["Types", s.byType],
        ["Collections", s.byCollection],
      ]) {
        const d = node(out, "details");
        node(d, "summary", title);
        node(
          d,
          "pre",
          Object.entries(counts)
            .map(([k, n]) => (title === "Types" ? k : path(k)) + " · " + n)
            .join("\n"),
        );
      }
    }
    if (tab === 1)
      checkbox(out, "Afficher aussi les groupes déjà examinés", showReviewed, (v) => {
        showReviewed = v;
        go(1);
      });
    if (tab === 1)
      list(
        plan.groups.filter((g) => showReviewed || !g.decision),
        (row, g) => {
          node(
            row,
            "strong",
            g.reason + " · " + Math.round(100 * g.similarityScore) + " % · " + (g.decision || g.matchType),
          );
          for (const r of g.items) {
            node(row, "h3", r.title);
            node(
              row,
              "p",
              [
                r.link,
                r.domain,
                new Date(r.createdAt).toLocaleDateString(),
                path(r.collectionId),
                tagNames(r),
                r.note,
                r.duplicateOf ? "Doublon de " + (cards.get(r.duplicateOf)?.title || r.duplicateOf) : "",
              ]
                .filter(Boolean)
                .join(" · "),
            );
          }
          button(row, "Ouvrir les liens", () => {
            if (g.items.length > 5 && !confirm("Ouvrir " + g.items.length + " onglets ?")) return;
            for (const r of g.items)
              if (isWebLink(r.link)) chrome.tabs.create({ url: r.link, active: false });
          });
          if (g.decision !== "Doublon confirmé")
            for (const label of ["Conserver les fiches", "Ignorer"])
              button(row, label, async () => {
                await mutateLibrary(
                  (state) =>
                    (state.writes["org:reviews"] = { ...state.entries["org:reviews"], [g.groupId]: label }),
                );
                g.decision = label;
                plan.operations = plan.operations.filter((op) => op.groupId !== g.groupId);
                draw();
              });
          if (g.decision === "Doublon confirmé") return;
          let primary = g.items[0].id;
          node(row, "span", "Fiche principale ");
          select(
            row,
            g.items.map((r) => [r.id, r.title + " · " + r.link]),
            primary,
            (v) => (primary = v),
          );
          button(row, "Confirmer le doublon dans le plan", () => {
            plan.operations = plan.operations.filter((op) => op.groupId !== g.groupId);
            for (const r of g.items)
              if (r.id !== primary)
                plan.propose("MARK_DUPLICATE", r.id, primary, g.reason, g.similarityScore).groupId =
                  g.groupId;
            go(6);
          });
        },
      );
    if (tab === 2 || tab === 3) {
      const kind = tab === 2 ? "collections" : "tags";
      button(out, "Voir les changements proposés", () => go(6));
      list(plan.issues[kind], (row, x) =>
        node(row, "div", x.entry.name + " (" + x.count + ") · " + x.reason),
      );
    }
    if (tab === 4) {
      button(out, "Organiser la sélection", () =>
        selected.size ? analyze(new Set(selected)) : (status.textContent = "Sélectionne des fiches."),
      );
      list(
        s.resources.filter((r) => r.needs.length),
        (row, r) =>
          checkbox(row, r.title + " · " + r.needs.join(", "), selected.has(r.id), (v) =>
            v ? selected.add(r.id) : selected.delete(r.id),
          ),
      );
    }
    if (tab === 5)
      list(plan.relationships, (row, r) => {
        node(row, "strong", cards.get(r.source).title + " → " + cards.get(r.target).title);
        node(
          row,
          "p",
          r.type + " · " + r.reason + " · confiance estimée " + Math.round(100 * r.confidence) + " %",
        );
      });
    if (tab === 6) {
      const all = plan.operations;
      const accepted = plan.acceptedOperations;
      node(
        out,
        "p",
        accepted.length +
          " acceptées · " +
          plan.rejectedOperations.length +
          " refusées · " +
          (all.length - accepted.length - plan.rejectedOperations.length) +
          " en attente. Confiance estimée, non calibrée.",
      );
      const preview = {collections: structuredClone(s.collections)};
      for (const op of all.filter((o) => o.status !== "REJECTED")) {
        const proposed = preview.collections;
        const c = proposed.find((x) => x.id === op.source);
        if (op.type === "CREATE_COLLECTION")
          proposed.push({ id: op.id, name: op.target, parentId: op.source });
        if (op.type === "CREATE_COLLECTION_WITH_RESOURCES")
          stageCollectionPath(preview, [...(op.parentPath || []), op.target]);
        if (op.type === "RENAME_COLLECTION" && c) c.name = op.target;
        if (op.type === "MOVE_COLLECTION" && c) c.parentId = op.target;
        if (op.type === "MERGE_COLLECTIONS" && c) {
          for (const child of proposed) if (child.parentId === c.id) child.parentId = op.target;
          proposed.splice(proposed.indexOf(c), 1);
        }
      }
      const tree = node(out, "details");
      tree.open = Boolean(classificationIds);
      node(tree, "summary", "Hiérarchie actuelle et proposée (hors refus)");
      pair(
        tree,
        ...[s.collections, preview.collections].map((items) =>
          items
            .map((c) => path(c.id, items))
            .sort()
            .join("\n"),
        ),
      );
      function decide(ops, value) {
        decideOrganization(plan, ops, value);
        picked.clear();
        draw();
      }
      for (const [label, value] of [
        ["Accepter", "ACCEPTED"],
        ["Refuser", "REJECTED"],
      ]) {
        button(out, label + " tout", () => decide(all, value));
        button(out, label + " la sélection", () =>
          decide(
            all.filter((o) => picked.has(o.id)),
            value,
          ),
        );
      }
      button(out, "Appliquer les changements approuvés", async () => {
        if (
          !confirm(
            "Appliquer " +
              accepted.length +
              " opérations dont " +
              accepted.filter(orgMerge).length +
              " fusions ? Chaque fusion retire la source et réaffecte toutes ses fiches à la cible.",
          )
        )
          return;
        busy = true;
        try {
          await applyOrganization(plan);
          status.textContent = "Changements appliqués.";
          plan = null;
          history = await orgHistory();
          go(7);
        } finally {
          busy = false;
          history = await orgHistory();
        }
      }).disabled = !accepted.length;
      list(all, (row, op) => {
        checkbox(
          row,
          { PENDING: "En attente", ACCEPTED: "Acceptée", REJECTED: "Refusée" }[op.status],
          picked.has(op.id),
          (v) => (v ? picked.add(op.id) : picked.delete(op.id)),
        );
        pair(row, ...explain(op));
        if (orgMerge(op)) {
          const members = s.resources.filter((r) =>
            op.type === "MERGE_TAGS" ? r.tagIds.includes(op.source) : r.collectionId === op.source,
          );
          const info = node(row, "details");
          node(
            info,
            "summary",
            "Source retirée · " + members.length + " fiches réaffectées · descriptions réunies",
          );
          node(info, "pre", members.map((r) => r.title).join("\n"));
        }
        node(
          row,
          "p",
          op.reason +
            (op.confidence === null ? "" : " · " + Math.round(op.confidence * 100) + " %") +
            " · Impact " +
            (op.impact==="HIGH"?"élevé":"faible"),
        );
        button(row, "Accepter", () => decide([op], "ACCEPTED"));
        button(row, "Refuser", () => decide([op], "REJECTED"));
        const edit = (v) => {
          if (v?.trim()) {
            editOrganization(plan, op, v);
            draw();
          }
        };
        if (["CREATE_COLLECTION", "CREATE_COLLECTION_WITH_RESOURCES", "RENAME_COLLECTION", "ADD_SUMMARY"].includes(op.type))
          button(row, "Modifier", () => edit(prompt("Nouvelle valeur", op.target)));
        else if (op.type !== "MARK_DUPLICATE") {
          const choices = op.type.includes("TAG")
            ? s.tags
                .filter(
                  (t) =>
                    orgMerge(op) || cards.get(op.source).tagIds.includes(t.id) === (op.type === "REMOVE_TAG"),
                )
                .map((t) => [t.id, t.name])
            : op.type === "UPDATE_RESOURCE_CLASSIFICATION"
              ? Object.keys(resourceTypes).map((k) => [k, k])
              : s.collections.map((c) => [c.id, path(c.id)]);
          select(
            row,
            choices.filter(([id]) => id !== op.source),
            op.target,
            edit,
          );
        }
      });
    }
  }
  tabs.forEach((label, i) => button(el("org-nav"), label, () => go(i)));
  async function openOrganizer(ids = null) {
    if (dialog.open || busy) return;
    const data = await chrome.storage.local.get(["org:settings", "org:capture", orgHistoryKey]);
    if (dialog.open || busy) return;
    settings = { ...organizerDefaults, ...data["org:settings"] };
    history = data[orgHistoryKey] || [];
    captures = data["org:capture"] || [];
    if (ids || classificationIds) {
      plan = null;
      status.textContent = "";
      picked.clear();
      selected.clear();
    }
    classificationIds = ids;
    el("org-start").textContent = ids ? `Analyser la sélection (${ids.size})` : "Analyser ma bibliothèque";
    [...el("org-nav").children].forEach((button, i) => { button.hidden = Boolean(ids && i < 6); });
    dialog.showModal();
    if (ids) {
      go(6);
      await analyze(ids);
    } else if (tab === 6 || tab === 7 || tab === 8) go(0);
    else draw();
  }
  el("open-organizer").onclick = () => openOrganizer();
  const incoming = new URLSearchParams(location.hash.slice(1)).getAll("classify").filter(Boolean);
  if (incoming.length) {
    window.history.replaceState(null, "", location.pathname + location.search);
    openOrganizer(new Set(incoming)).catch(error => { status.textContent = error.message; });
  }
  el("org-start").onclick = () => analyze();
  el("org-stop").onclick = () => controller?.abort();
  el("org-close").onclick = () => dialog.close();
  dialog.onclose = () => controller?.abort();
})();
