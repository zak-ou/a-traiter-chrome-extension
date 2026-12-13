(() => {
  if (window.__aTraiterSelectionLoaded) return;
  window.__aTraiterSelectionLoaded = true;

  const HOST_ID = "a-traiter-selection-host";
  let host = null;
  let button = null;
  let labelSpan = null;
  let currentText = "";
  let isBusy = false;
  let capturesPaused = true;
  let pauseChanged = false;
  let hideTimer = null;
  let showTimer = null;

  chrome.runtime.onMessage.addListener((message,sender) => {
    if (sender.id !== chrome.runtime.id || message?.type !== "CAPTURE_PAUSE_CHANGED") return;
    pauseChanged = true;
    capturesPaused = message.paused === true;
    if (capturesPaused) hidePill();
  });

  chrome.runtime.sendMessage({type:"CAPTURE_PAUSE_STATE"}).then(response => {
    if (!pauseChanged && response?.ok) capturesPaused = response.paused === true;
  }).catch(() => {});

  function ensureUI() {
    if (host) return;

    host = document.createElement("div");
    host.id = HOST_ID;
    host.style.cssText = "all: initial; position: fixed; top: 0; left: 0; z-index: 2147483647; pointer-events: none;";

    const shadow = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = `
      :host {
        all: initial;
      }
      .pill {
        position: fixed;
        top: 0;
        left: 0;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 5px 12px;
        border: 1px solid rgba(31, 35, 40, 0.15);
        border-radius: 6px;
        background: #1f883d;
        color: #ffffff;
        font: 600 12.5px/20px -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif;
        box-shadow: 0 8px 24px rgba(140, 149, 159, 0.25), 0 1px 0 rgba(31, 35, 40, 0.08);
        cursor: pointer;
        pointer-events: auto;
        user-select: none;
        opacity: 0;
        transform: translateY(4px) scale(0.97);
        transition: opacity 100ms ease, transform 100ms ease, background-color 80ms ease;
      }
      .pill.visible {
        opacity: 1;
        transform: translateY(0) scale(1);
      }
      .pill:hover:not(:disabled) {
        background: #1a7f37;
      }
      .pill:active:not(:disabled) {
        transform: scale(0.97);
      }
      .pill:disabled {
        cursor: default;
      }
      .pill.saved {
        background: #1a7f37;
      }
      .pill.error {
        background: #cf222e;
      }
      @media (prefers-color-scheme: dark) {
        .pill {
          border-color: rgba(240, 246, 252, 0.15);
          background: #238636;
          box-shadow: 0 8px 24px #010409, 0 1px 3px rgba(0, 0, 0, 0.4);
        }
        .pill:hover:not(:disabled) {
          background: #2ea043;
        }
        .pill.saved {
          background: #2ea043;
        }
        .pill.error {
          background: #da3633;
        }
      }
      .pill svg {
        width: 14px;
        height: 14px;
        flex-shrink: 0;
      }
    `;

    button = document.createElement("button");
    button.type = "button";
    button.className = "pill";
    button.setAttribute("aria-label", "Enregistrer la sélection dans À traiter");

    const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    icon.setAttribute("viewBox", "0 0 16 16");
    icon.setAttribute("fill", "none");
    icon.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "M4 2.5A1.5 1.5 0 0 1 5.5 1h5A1.5 1.5 0 0 1 12 2.5v11.79a.5.5 0 0 1-.8.4L8 12.2l-3.2 2.49a.5.5 0 0 1-.8-.4V2.5Z");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.4");
    path.setAttribute("stroke-linejoin", "round");
    icon.appendChild(path);

    labelSpan = document.createElement("span");
    labelSpan.textContent = "À traiter";

    button.append(icon, labelSpan);

    // Keep the page selection intact when clicking the floating button.
    const keepSelection = event => {
      event.preventDefault();
      event.stopPropagation();
    };
    button.addEventListener("pointerdown", keepSelection);
    button.addEventListener("mousedown", keepSelection);
    button.addEventListener("click", handleSaveClick);

    shadow.append(style, button);
    (document.body || document.documentElement).appendChild(host);
  }

  function clearTimers() {
    if (hideTimer) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
    if (showTimer) {
      clearTimeout(showTimer);
      showTimer = null;
    }
  }

  function hidePill() {
    clearTimers();
    if (!host || !button) return;
    button.classList.remove("visible", "saved", "error");
    button.disabled = false;
    labelSpan.textContent = "À traiter";
    host.style.display = "none";
    isBusy = false;
    currentText = "";
  }

  function isEditableTarget(node) {
    const el = node?.nodeType === Node.TEXT_NODE ? node.parentElement : node;
    if (!el || typeof el.closest !== "function") return false;
    return Boolean(el.closest("input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=textbox]"));
  }

  function getSelectionRect(selection) {
    if (!selection.rangeCount) return null;
    const range = selection.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0) return rect;
    const rects = range.getClientRects();
    return rects.length > 0 ? rects[0] : null;
  }

  function showPillForSelection() {
    if (capturesPaused || isBusy) return;

    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) {
      hidePill();
      return;
    }

    const text = selection.toString().trim();
    if (!text) {
      hidePill();
      return;
    }

    if (isEditableTarget(selection.anchorNode) || isEditableTarget(selection.focusNode)) {
      hidePill();
      return;
    }

    const rect = getSelectionRect(selection);
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      hidePill();
      return;
    }

    ensureUI();
    clearTimers();
    currentText = text;
    button.classList.remove("saved", "error");
    button.disabled = false;
    labelSpan.textContent = "+ À traiter";

    host.style.display = "block";
    button.classList.remove("visible");

    const margin = 8;
    const width = button.offsetWidth || 96;
    const height = button.offsetHeight || 30;

    let left = rect.left + rect.width / 2 - width / 2;
    left = Math.max(margin, Math.min(left, window.innerWidth - width - margin));

    let top = rect.top - height - margin;
    if (top < margin) {
      top = rect.bottom + margin;
    }
    top = Math.max(margin, Math.min(top, window.innerHeight - height - margin));

    button.style.left = `${Math.round(left)}px`;
    button.style.top = `${Math.round(top)}px`;

    requestAnimationFrame(() => {
      if (button && host.style.display !== "none") {
        button.classList.add("visible");
      }
    });
  }

  async function handleSaveClick(event) {
    event.preventDefault();
    event.stopPropagation();
    if (capturesPaused || isBusy || !currentText) return;

    isBusy = true;
    button.disabled = true;
    labelSpan.textContent = "Enregistrement…";

    try {
      const response = await chrome.runtime.sendMessage({
        type: "save-selection",
        title: document.title,
        note: currentText,
        link: window.location.href
      });
      if (capturesPaused) return;

      if (response?.ok) {
        button.classList.add("saved");
        labelSpan.textContent = "✓ Enregistré";
      } else {
        button.classList.add("error");
        labelSpan.textContent = "Impossible";
      }
    } catch {
      if (capturesPaused) return;
      button.classList.add("error");
      labelSpan.textContent = "Rechargez la page";
    }

    hideTimer = setTimeout(() => {
      hidePill();
    }, 1100);
  }

  function scheduleSelectionCheck() {
    if (capturesPaused || isBusy) return;
    if (showTimer) clearTimeout(showTimer);
    showTimer = setTimeout(showPillForSelection, 15);
  }

  document.addEventListener("mouseup", scheduleSelectionCheck, true);
  document.addEventListener("keyup", event => {
    const key = event.key;
    if (typeof key !== "string") return;
    if (key === "Escape") {
      hidePill();
      return;
    }
    if (event.shiftKey || key.startsWith("Arrow") || ((event.ctrlKey || event.metaKey) && key.toLowerCase() === "a")) {
      scheduleSelectionCheck();
    }
  }, true);

  document.addEventListener("pointerdown", event => {
    if (!host || host.style.display === "none" || isBusy) return;
    if (event.target !== host) hidePill();
  }, true);

  document.addEventListener("selectionchange", () => {
    if (isBusy || !host || host.style.display === "none") return;
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || !selection.toString().trim()) {
      hidePill();
    }
  });

  window.addEventListener("scroll", () => {
    if (!isBusy && host && host.style.display !== "none") hidePill();
  }, { passive: true });

  window.addEventListener("resize", () => {
    if (!isBusy && host && host.style.display !== "none") hidePill();
  }, { passive: true });
})();
