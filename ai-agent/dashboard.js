(() => {
  const dialog = document.getElementById("agent-dialog");
  const thread = document.getElementById("agent-thread");
  const status = document.getElementById("agent-status");
  const input = document.getElementById("agent-input");
  const form = document.getElementById("agent-form");
  const history = document.getElementById("agent-history");
  const turns = document.getElementById("agent-turns");
  const cancel = document.getElementById("agent-stop");
  let conversation, reply, controller;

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
    conversation = { id: crypto.randomUUID(), date: Date.now(), messages: [], references: [], results: [] };
    reply = null;
    history.value = "";
    render();
  }
  async function loadHistory() {
    const items = await agentMemory();
    history.replaceChildren(
      new Option("Nouvelle conversation", ""),
      ...items.map(
        (c) => new Option(c.messages[0]?.text.slice(0, 55) || new Date(c.date).toLocaleString(), c.id),
      ),
    );
    history.value = conversation?.id || "";
  }
  function message(role, text) {
    const item = add(thread, "article");
    add(item, "strong", role === "user" ? "Vous" : "Assistant");
    add(item, "p", text);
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
    for (const item of conversation.messages) message(item.role, item.text);
    for (const result of reply?.results || []) {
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
      form.querySelector("button[type=submit]").disabled = false;
    }
  }

  document.getElementById("open-agent").onclick = async () => {
    if (!conversation) fresh();
    dialog.showModal();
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
        turns: Number(turns.value),
        signal,
        progress: (text) => (status.textContent = text),
      });
      render();
      await loadHistory();
    });
  };
})();
