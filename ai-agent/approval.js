const agentApprovalSeals = new WeakMap();
const agentSeal = (plan) => JSON.stringify([plan.baseline, plan.items, plan.organization?.operations]);
const agentSpecial = (name) =>
  ["create_link_resource", "apply_organization_plan", "analyze_resource", "analyze_resources"].includes(name);
const agentFingerprint = (state) =>
  orgHash([
    state.collections,
    state.tags,
    state.resources
      .map((r) => {
        const { lastViewedAt, ...card } = r;
        return card;
      })
      .sort((a, b) => a.id.localeCompare(b.id)),
  ]);

function agentUrlAllowed(url, message) {
  if (!isWebLink(url)) return false;
  const parsed = new URL(url);
  if (parsed.username || parsed.password) return false;
  return message.split(/\s+/).some((word) => isWebLink(word) && new URL(word).href === parsed.href);
}

function checkAgentWrite(name, args, state, context) {
  const tool = validateAgentCall(name, args);
  if (tool.risk === "READ_ONLY") throw Error("Cette opération ne modifie pas la bibliothèque.");
  if (name === "create_link_resource" && !agentUrlAllowed(args.url, context.message))
    throw Error("Indique l’URL complète dans ton message.");
  if (name.startsWith("analyze_resource"))
    for (const id of args.ids || [args.id]) agentRequire(state.resources.filter(agentPublic), id);
  if (name === "apply_organization_plan" && !context.organization?.operations.length)
    throw Error("Aucun changement Smart Organizer à proposer.");
}

async function makeAgentApproval(actions, context) {
  const current = await readLibrary();
  if (context.base && context.base !== (await agentFingerprint(current)))
    throw Error("La bibliothèque a changé pendant la préparation.");
  const baseline = await agentFingerprint(current);
  const items = actions.map((action) => {
    const { name, args } = action;
    checkAgentWrite(name, args, current, context);
    if (!agentSpecial(name)) agentStage(structuredClone(current), new Set(), name, args);
    return { id: crypto.randomUUID(), name, args, risk: agentTools[name].risk, status: "WAITING_APPROVAL" };
  });
  const plan = {
    id: crypto.randomUUID(),
    items,
    baseline,
    organization: context.organization,
    message: context.message,
  };
  agentApprovalSeals.set(plan, agentSeal(plan));
  return plan;
}

function editAgentAction(plan, item, args) {
  if (agentApprovalSeals.get(plan) !== agentSeal(plan) || !plan.items.includes(item))
    throw Error("Plan expiré.");
  validateAgentCall(item.name, args);
  item.args = args;
  agentApprovalSeals.set(plan, agentSeal(plan));
}

async function approveAgentPlan(plan, selected, organizationSelected, callAI, signal) {
  if (agentApprovalSeals.get(plan) !== agentSeal(plan)) throw Error("Plan expiré ou déjà utilisé.");
  if (selected.some((id) => !plan.items.some((item) => item.id === id))) throw Error("Action inconnue.");
  if ((await agentFingerprint(await readLibrary())) !== plan.baseline)
    throw Error("Plan obsolète. Relance la demande.");
  agentApprovalSeals.delete(plan);
  const actions = plan.items.filter((item) => selected.includes(item.id));
  const result = plan.items
    .filter((item) => !selected.includes(item.id))
    .map((item) => ({ ...item, status: "REJECTED" }));
  const normal = actions.filter((item) => !agentSpecial(item.name));
  if (normal.length) {
    try {
      await mutateLibrary(async (state, affected) => {
        if ((await agentFingerprint(state)) !== plan.baseline)
          throw Error("Plan obsolète. Relance la demande.");
        for (const item of normal) {
          signal.throwIfAborted();
          checkAgentWrite(item.name, item.args, state, plan);
          agentStage(state, affected, item.name, item.args);
        }
      });
      result.push(...normal.map((item) => ({ ...item, status: "COMPLETED" })));
    } catch (error) {
      result.push(
        ...normal.map((item) => ({
          ...item,
          status: signal.aborted ? "CANCELLED" : "FAILED",
          error: error.message,
        })),
      );
    }
  }
  if (normal.length && result.some((item) => item.status === "FAILED" || item.status === "CANCELLED")) {
    return [
      ...result,
      ...actions
        .filter((item) => agentSpecial(item.name))
        .map((item) => ({
          ...item,
          status: "CANCELLED",
          error: "Le lot principal doit réussir avant ces actions.",
        })),
    ];
  }
  let baseline = normal.length ? await agentFingerprint(await readLibrary()) : plan.baseline;
  for (const item of actions.filter((item) => agentSpecial(item.name))) {
    try {
      signal.throwIfAborted();
      const state = await readLibrary();
      if ((await agentFingerprint(state)) !== baseline) throw Error("Plan obsolète. Relance la demande.");
      checkAgentWrite(item.name, item.args, state, plan);
      let data;
      if (item.name === "apply_organization_plan") {
        const org = plan.organization;
        const chosen = org.operations.filter((op) => organizationSelected.includes(op.id));
        if (!chosen.length) throw Error("Sélectionne les changements de classement à appliquer.");
        decideOrganization(org, chosen, "ACCEPTED");
        data = await applyOrganization(org);
        data = { id: data.id, applied: chosen.length };
      } else if (item.name === "create_link_resource") {
        const response = await chrome.runtime.sendMessage({
          type: "CAPTURE_LINKS",
          links: [{ url: item.args.url, source: "PASTED_URL" }],
        });
        data = response?.items?.[0];
        if (!data || data.error) throw Error(data?.error || "Capture indisponible.");
      } else {
        data = [];
        for (const id of item.args.ids || [item.args.id]) {
          signal.throwIfAborted();
          try {
            await callAI("AI_ANALYZE_RESOURCE", { resourceId: id }, signal);
            data.push({ id, status: "COMPLETED" });
          } catch (error) {
            data.push({ id, status: signal.aborted ? "CANCELLED" : "FAILED", error: error.message });
          }
        }
        if (data.some((r) => r.status !== "COMPLETED")) {
          result.push({ ...item, status: "FAILED", data, error: "Certaines analyses ont échoué." });
          continue;
        }
      }
      result.push({ ...item, status: "COMPLETED", data });
      baseline = await agentFingerprint(await readLibrary());
    } catch (error) {
      result.push({ ...item, status: signal.aborted ? "CANCELLED" : "FAILED", error: error.message });
    }
  }
  return result;
}
