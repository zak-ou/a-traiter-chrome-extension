(() => {
  const dialog = document.getElementById("agent-dialog");
  const thread = document.getElementById("agent-thread");
  const status = document.getElementById("agent-status");
  const input = document.getElementById("agent-input");
  const form = document.getElementById("agent-form");
  const history = document.getElementById("agent-history");
  const turns = document.getElementById("agent-turns");
  const cancel = document.getElementById("agent-stop");
  const get = (id) => document.getElementById(id);
  let conversation,
    reply,
    controller,
    page = 0,
    selection = [];
  const preview = get("agent-preview");

  function add(parent, tag, text) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    parent.append(node);
    return node;
  }
  function button(parent, label, handler) {
    const node = add(parent, "button", label);
    node.type = "button";
    node.onclick = async () => {
      try {
        await handler();
      } catch (error) {
        status.textContent = error.message;
      }
    };
    return node;
  }
  function fresh() {
    selection = [];
    conversation = { id: crypto.randomUUID(), date: Date.now(), messages: [], references: [], results: [] };
    reply = null;
    history.value = "";
    render();
  }
  async function loadHistory() {
    const result = assistantHistoryPage(await agentMemory(), get("agent-search").value, page);
    page = result.index;
    get("agent-prev").disabled = page === 0;
    get("agent-next").disabled = page + 1 >= result.pages;
    const items = result.items;
    history.replaceChildren(
      new Option("Nouvelle conversation", ""),
      ...items.map((c) => new Option(c.title + " · " + new Date(c.updatedAt).toLocaleDateString(), c.id)),
    );
    history.value = conversation?.id || "";
  }
  function message(role, text, sources = [], previous = "") {
    const item = add(thread, "article");
    add(item, "strong", role === "user" ? "Vous" : "Assistant");
    add(item, "p", text);
    if (role !== "assistant") return;
    if (sources.length) {
      const details = add(item, "details");
      details.open = true;
      add(details, "summary", sources.length + " source(s) utilisée(s)");
      for (const source of sources) {
        const card = libraryState.resources.find((r) => r.id === source.id);
        const row = add(details, "p");
        if (card && publicKnowledgeResource(card)) {
          const link = add(row, "a", card.title);
          link.href = card.link;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          row.append(" · " + source.basis);
        } else row.textContent = source.title + " · Source indisponible";
      }
    }
    const actions = add(item, "div");
    actions.className = "agent-bar";
    button(actions, "Copier", () => navigator.clipboard.writeText(text));
    if (previous)
      button(actions, "Reprendre la question", () => {
        input.value = previous;
        input.focus();
      });
    button(actions, "Question complémentaire", () => input.focus());
  }
  function details(parent, label, data) {
    const node = add(parent, "details");
    add(node, "summary", label);
    add(node, "pre", JSON.stringify(data, null, 2));
    return node;
  }
  function checkbox(parent, label, checked = true) {
    const line = add(parent, "label");
    const box = add(line, "input");
    box.type = "checkbox";
    box.checked = checked;
    line.append(" " + label);
    return box;
  }
  function renderPlan(plan) {
    const section = add(thread, "section");
    add(section, "h3", "Actions à confirmer");
    const selected = new Map(),
      orgSelected = new Map();
    for (const item of plan.items) {
      const row = add(section, "article");
      const label = agentTools[item.name].description;
      selected.set(
        item.id,
        checkbox(row, label + " · " + (item.risk === "HIGH_IMPACT" ? "impact élevé" : "modification"), false),
      );
      details(row, "Paramètres proposés", item.args);
      if (item.name === "merge_tags") {
        readLibrary()
          .then((state) => {
            if (!row.isConnected) return;
            const source = state.tags.find((t) => t.id === item.args.id);
            const target = state.tags.find((t) => t.id === item.args.targetId);
            const members = state.resources.filter((r) => r.tagIds?.includes(item.args.id));
            details(
              row,
              "Fusion de " + (source?.name || item.args.id) + " vers " + (target?.name || item.args.targetId),
              { affected: members.length, preview: members.slice(0, 20).map((r) => r.title) },
            );
          })
          .catch(() => {});
      }
      if (item.name === "apply_organization_plan") {
        const { snapshot, operations } = plan.organization;
        const names = new Map(
          [...snapshot.resources, ...snapshot.collections, ...snapshot.tags].map((x) => [
            x.id,
            x.title || x.name,
          ]),
        );
        const list = add(row, "details");
        add(list, "summary", operations.length + " propositions Smart Organizer");
        for (const op of operations) {
          const line = add(list, "div");
          orgSelected.set(
            op.id,
            checkbox(
              line,
              op.type +
                " · " +
                (names.get(op.source) || op.source || "") +
                " → " +
                (names.get(op.target) || op.target) +
                " · " +
                op.reason,
              false,
            ),
          );
        }
      } else {
        const edit = add(row, "details");
        add(edit, "summary", "Modifier les paramètres");
        const entries = Object.entries(agentTools[item.name].schema.properties);
        const fields = entries.map(([key, schema]) => {
          const label = add(edit, "label", key);
          const input = add(label, "input");
          input.value = Array.isArray(item.args[key]) ? item.args[key].join(", ") : item.args[key] || "";
          return { key, schema, input };
        });
        button(edit, "Enregistrer la modification", () => {
          if (controller) return;
          editAgentAction(
            plan,
            item,
            Object.fromEntries(
              fields
                .filter((x) => x.input.value.trim())
                .map(({ key, schema, input }) => [
                  key,
                  schema.type === "array" ? input.value.split(",").map((x) => x.trim()) : input.value.trim(),
                ]),
            ),
          );
          render();
        });
      }
    }
    const bar = add(section, "div");
    bar.className = "agent-bar";
    button(bar, "Tout sélectionner", () => {
      for (const box of [...selected.values(), ...orgSelected.values()]) box.checked = true;
    });
    button(bar, "Tout refuser", async () => {
      if (controller) return;
      agentApprovalSeals.delete(plan);
      reply.plan = null;
      conversation.pending = null;
      conversation.messages.push(agentReplyRecord("assistant", "Toutes les actions ont été refusées."));
      await storeAgentConversation(conversation);
      render();
    });
    button(bar, "Exécuter les actions cochées", async () => {
      if (controller) return;
      const ids = [...selected].filter(([, box]) => box.checked).map(([id]) => id);
      const orgIds = [...orgSelected].filter(([, box]) => box.checked).map(([id]) => id);
      if (!ids.length) throw Error("Sélectionne les actions que tu souhaites approuver.");
      if (!confirm("Appliquer " + ids.length + " action(s) sélectionnée(s) ?")) return;
      await runBusy(async (signal) => {
        const results = await approveAgentPlan(plan, ids, orgIds, agentAI, signal);
        reply.plan = null;
        reply.execution = results;
        conversation.pending = null;
        conversation.messages.push(
          agentReplyRecord(
            "assistant",
            results
              .map(
                (r) =>
                  r.name +
                  " · " +
                  { COMPLETED: "terminé", REJECTED: "refusé", CANCELLED: "annulé", FAILED: "échec" }[
                    r.status
                  ] +
                  (r.error ? " · " + r.error : ""),
              )
              .join("\n"),
          ),
        );
        await storeAgentConversation(conversation);
        render();
      });
    });
  }
  function render() {
    thread.replaceChildren();
    renderSelection();
    if (!conversation.messages.length) {
      const suggestions = add(thread, "div");
      suggestions.className = "agent-bar";
      for (const text of [
        "Trouve mes liens AWS",
        "Résume mes dernières ressources",
        "Identifie les doublons",
        "Organise mes ressources",
      ])
        button(suggestions, text, () => {
          input.value = text;
          input.focus();
        });
    }
    let previous = "";
    for (const item of conversation.messages) {
      message(item.role, item.text, Array.isArray(item.sources) ? item.sources : [], previous);
      if (item.role === "user") previous = item.text;
    }
    for (const result of reply?.results || []) {
      if (result.data?.recommendations?.length) {
        const suggestions = add(thread, "details");
        add(suggestions, "summary", "Suggestions à partir de ces liens");
        for (const hint of result.data.recommendations) add(suggestions, "p", hint);
      }
      const row = details(
        thread,
        result.toolName + " · " + result.status,
        result.data || result.error || "En attente de confirmation",
      );
      for (const r of result.data?.resources || [])
        button(row, r.title, () => {
          dialog.close();
          openResourceDetails(r.id);
        });
    }
    if (reply?.execution) details(thread, "Résultats de l’exécution", reply.execution);
    if (reply?.plan) renderPlan(reply.plan);
    else if (conversation.pending)
      add(thread, "p", "L’ancien plan a été interrompu. Relance la demande pour le préparer à nouveau.");
  }

  async function runBusy(action) {
    if (controller) return;
    controller = new AbortController();
    const timeout = setTimeout(() => controller?.abort(Error("Délai de l’assistant dépassé.")), 90000);
    cancel.hidden = false;
    form.querySelector("button[type=submit]").disabled = true;
    try {
      await action(controller.signal);
      status.textContent = "Terminé.";
    } catch (error) {
      status.textContent = error.message;
    } finally {
      clearTimeout(timeout);
      controller = null;
      cancel.hidden = true;
      preview.hidden = true;
      preview.textContent = "";
      form.querySelector("button[type=submit]").disabled = false;
    }
  }

  async function openAssistant(ids) {
    if (!conversation) fresh();
    if (ids) selection = ids.slice(0, 12);
    if (!dialog.open) dialog.showModal();
    render();
    await loadPreferences();
    await loadHistory();
    turns.value = (await chrome.storage.local.get("agent:turns"))["agent:turns"] || agentDefaultTurns;
    try {
      const ai = await askAIWorker("AI_GET_SETTINGS");
      document.getElementById("agent-connection").textContent =
        ai.settings.enabled && ai.hasKey && ai.hasPermission
          ? "Groq configuré · " + ai.settings.model
          : "Configure Groq dans les paramètres IA.";
    } catch (error) {
      status.textContent = error.message;
    }
  }
  function renderSelection() {
    const host = get("agent-selection");
    host.replaceChildren();
    button(host, "Joindre la sélection", () => {
      const ids = [...selectedResources];
      if (!ids.length) {
        status.textContent = "Coche des liens dans la bibliothèque.";
        return;
      }
      selection = ids.slice(0, 12);
      renderSelection();
    });
    for (const id of selection) {
      const card = libraryState.resources.find((r) => r.id === id);
      if (!card) continue;
      button(host, (publicKnowledgeResource(card) ? card.title : "Lien privé exclu") + " ×", () => {
        selection = selection.filter((x) => x !== id);
        renderSelection();
      });
    }
  }
  async function loadPreferences() {
    const prefs = await assistantPreferences();
    get("assistant-memory").checked = prefs.enabled;
    get("assistant-language").value = prefs.language;
    get("assistant-detail").value = prefs.detail;
    get("assistant-format").value = prefs.format;
    get("assistant-recommendations").checked = prefs.recommendations;
  }
  get("assistant-save").onclick = async () => {
    const enabled = get("assistant-memory").checked;
    await chrome.storage.local.set({
      [assistantPreferencesKey]: {
        enabled,
        recommendations: get("assistant-recommendations").checked,
        ...(enabled
          ? {
              language: get("assistant-language").value,
              detail: get("assistant-detail").value,
              format: get("assistant-format").value,
            }
          : {}),
      },
    });
    status.textContent = "Préférences enregistrées.";
    await loadPreferences();
  };
  get("assistant-clear").onclick = async () => {
    await chrome.storage.local.remove(assistantPreferencesKey);
    await loadPreferences();
    status.textContent = "Préférences effacées.";
  };
  get("open-agent").onclick = () => openAssistant();
  get("bulk-ask").onclick = () => openAssistant([...selectedResources]);
  get("agent-ai-settings").onclick = () => {
    dialog.close();
    openAISettings();
  };
  get("agent-search").oninput = () => {
    page = 0;
    loadHistory();
  };
  get("agent-prev").onclick = () => {
    page--;
    loadHistory();
  };
  get("agent-next").onclick = () => {
    page++;
    loadHistory();
  };
  get("agent-rename").onclick = async () => {
    if (controller) return;
    const value = prompt("Titre de la conversation", conversation.title || "");
    if (!value?.trim()) return;
    conversation.title = cleanAnalysisText(value, 90) || "Conversation";
    await storeAgentConversation(conversation);
    await loadHistory();
  };
  document.getElementById("agent-close").onclick = () => dialog.close();
  document.getElementById("agent-new").onclick = () => {
    if (!controller) fresh();
  };
  document.getElementById("agent-delete").onclick = async () => {
    if (controller || !confirm("Supprimer cette conversation locale ?")) return;
    await storeAgentConversation(null, conversation.id);
    fresh();
    await loadHistory();
  };
  cancel.onclick = () => controller?.abort(Error("Demande annulée."));
  dialog.onclose = () => controller?.abort(Error("Session fermée."));
  history.onchange = async () => {
    if (controller) {
      history.value = conversation.id;
      return;
    }
    const stored = (await agentMemory()).find((item) => item.id === history.value);
    if (!stored) {
      fresh();
      return;
    }
    conversation = stored;
    selection = [];
    reply = null;
    render();
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    if (controller || !input.value.trim()) return;
    if (reply?.plan && !confirm("Remplacer le plan en attente par cette demande ?")) return;
    const text = input.value.trim();
    input.value = "";
    render();
    message("user", text);
    runBusy(async (signal) => {
      await chrome.storage.local.set({ "agent:turns": Number(turns.value) });
      reply = await runAgent({
        message: text,
        conversation,
        selection,
        onPreview: (text) => {
          preview.hidden = !text;
          preview.textContent = text;
        },
        turns: Number(turns.value),
        signal,
        progress: (text) => (status.textContent = text),
      });
      render();
      await loadHistory();
    });
  };
})();
