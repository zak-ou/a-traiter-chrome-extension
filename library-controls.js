function collectionOptions(select, collections, label = "Inbox — Non classées", exclude = new Set()) {
  const previous = select.value;
  const options = collections.filter(item => !exclude.has(item.id))
    .map(item => [item.id, pathTo(collections, item.id).map(part => part.name).join(" › ")])
    .sort((a, b) => a[1].localeCompare(b[1], "fr"));
  select.replaceChildren(new Option(label, ""), ...options.map(([id, name]) => new Option(name, id)));
  if (options.some(([id]) => id === previous)) select.value = previous;
}

function tagPicker(host, { create = false } = {}) {
  const search = document.createElement("input");
  search.type = "search";
  search.placeholder = "Rechercher un tag";
  search.setAttribute("aria-label", "Rechercher un tag");
  const options = document.createElement("div");
  options.className = "tag-options";
  const message = document.createElement("span");
  message.setAttribute("role", "status");
  const selected = new Set();
  let tags = [];
  function render() {
    const query = normalizedName(search.value);
    const matches = tags.filter(tag => selected.has(tag.id) || tag.normalizedName.includes(query));
    options.replaceChildren(...matches.map(tag => {
      const label = document.createElement("label");
      const check = document.createElement("input");
      check.type = "checkbox";
      check.checked = selected.has(tag.id);
      check.addEventListener("change", () => {
        if (check.checked) selected.add(tag.id);
        else selected.delete(tag.id);
        host.dispatchEvent(new Event("tagschange", { bubbles: true }));
      });
      label.append(check, " ", tag.name);
      return label;
    }));
    if (!matches.length) options.textContent = "Aucun tag correspondant.";
  }
  host.append(search, options);
  if (create) {
    const add = document.createElement("button");
    add.type = "button";
    add.textContent = "Créer le tag saisi";
    add.addEventListener("click", async () => {
      add.disabled = true;
      message.textContent = "";
      try {
        const tag = await tagManager.find(search.value) || await tagManager.save({ name: search.value });
        tags = await tagManager.getAll();
        selected.add(tag.id);
        search.value = "";
        render();
      } catch (error) {
        message.textContent = error.message;
      } finally {
        add.disabled = false;
      }
    });
    host.append(add, message);
  }
  search.addEventListener("input", render);
  return {
    get value() { return [...selected]; },
    set value(ids) { selected.clear(); for (const id of ids || []) selected.add(id); render(); },
    refresh(next) {
      tags = [...next].sort((a, b) => a.name.localeCompare(b.name, "fr"));
      for (const id of selected) if (!tags.some(tag => tag.id === id)) selected.delete(id);
      render();
    }
  };
}

function placementControls(host) {
  const select = document.createElement("select");
  const collectionLabel = document.createElement("label");
  collectionLabel.append("Collection", select);
  const add = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = "Créer une collection ici";
  const name = document.createElement("input");
  name.placeholder = "Nom de la collection";
  name.setAttribute("aria-label", name.placeholder);
  const create = document.createElement("button");
  create.type = "button";
  create.textContent = "Créer la collection";
  const message = document.createElement("span");
  message.setAttribute("role", "status");
  add.append(summary, name, create, message);
  const tags = document.createElement("fieldset");
  const legend = document.createElement("legend");
  legend.textContent = "Tags";
  tags.append(legend);
  const picker = tagPicker(tags, { create: true });
  host.append(collectionLabel, add, tags);
  create.addEventListener("click", async () => {
    create.disabled = true;
    message.textContent = "";
    try {
      const item = await collectionManager.save({ name: name.value, parentId: select.value || null });
      collectionOptions(select, await collectionManager.getAll());
      select.value = item.id;
      name.value = "";
      add.open = false;
    } catch (error) {
      message.textContent = error.message;
    } finally {
      create.disabled = false;
    }
  });
  return {
    get value() { return { collectionId: select.value || null, tagIds: picker.value }; },
    set value(value) { select.value = value.collectionId || ""; picker.value = value.tagIds; },
    refresh(state) { collectionOptions(select, state.collections); picker.refresh(state.tags); }
  };
}
