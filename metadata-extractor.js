function extractPageData(includeLinks, includeExcerpt = false) {
  const meta = selector => document.querySelector(selector)?.content?.trim() || "";
  const values = {
    link: location.href,
    title: document.title.trim(),
    favicon: document.querySelector('link[rel~="icon"]')?.href || "",
    description: meta('meta[name="description"]'),
    openGraphTitle: meta('meta[property="og:title"]'),
    openGraphDescription: meta('meta[property="og:description"]'),
    openGraphImage: meta('meta[property="og:image"]'),
    siteName: meta('meta[property="og:site_name"]'),
    language: document.documentElement.lang,
    note: window.getSelection()?.toString().trim() || ""
  };
  if (!includeLinks && document.querySelector('input[type="password"]')) values.privatePage = true;
  if (includeExcerpt && !values.privatePage) {
    const root = document.querySelector("article, main, [role=main]");
    const lines = new Set();
    let size = 0;
    for (const block of root?.querySelectorAll("h1, h2, h3, p") || []) {
      if (block.closest("nav, aside, footer, form, [hidden], [aria-hidden=true], [contenteditable=true]")) continue;
      const line = block.innerText.trim();
      if (!line || lines.has(line)) continue;
      lines.add(line.slice(0, 3600));
      size += line.length + 1;
      if (size > 3600) break;
    }
    if (lines.size) {
      values.extractedContent = [...lines].join("\n").slice(0, 3600);
      values.extractedContentPartial = size > 3600;
    }
  }
  if (!includeLinks) return values;

  const links = new Map();
  for (const anchor of document.querySelectorAll("a[href]")) {
    if (anchor.getAttribute("href").trim().startsWith("#") || !/^https?:/.test(anchor.href)) continue;
    if (!links.has(anchor.href)) links.set(anchor.href, "");
    const title = anchor.textContent.trim() || anchor.getAttribute("aria-label") || anchor.title || "";
    if (!links.get(anchor.href) && title) links.set(anchor.href, title);
  }
  return { ...values, links: [...links].map(([link, title]) => ({ link, title })) };
}

function suggestType(link) {
  if (!isWebLink(link)) return "OTHER";
  const { hostname, pathname } = new URL(link);
  if (hostname === "docs.google.com" && pathname.startsWith("/document/")) return "GOOGLE_DOC";
  if (hostname === "docs.google.com" && pathname.startsWith("/spreadsheets/")) return "GOOGLE_SHEET";
  if (/\.pdf$/i.test(pathname)) return "PDF";
  if (/(^|\.)youtube\.com$|^youtu\.be$|(^|\.)vimeo\.com$/.test(hostname)) return "VIDEO";
  if (hostname === "github.com" && /^\/[^/]+\/[^/]+/.test(pathname)) return "GITHUB_REPOSITORY";
  if (/^docs\.|^developer\./.test(hostname) || /\/(docs|documentation)\b/.test(pathname)) return "DOCUMENTATION";
  if (/(^|\.)(coursera\.org|udemy\.com|edx\.org)$/.test(hostname)) return "COURSE";
  return "WEBSITE";
}

function prepareCandidates(entries) {
  const candidates = new Map();
  let invalid = 0;
  let repeated = 0;
  for (const entry of entries) {
    const link = entry.link.trim();
    if (!isWebLink(link)) {
      invalid++;
      continue;
    }
    const key = comparableUrl(link);
    if (candidates.has(key)) {
      repeated++;
      continue;
    }
    candidates.set(key, {
      title: entry.title?.trim() || link,
      originalTitle: entry.title?.trim() || "",
      link,
      favicon: isWebLink(entry.favicon) ? entry.favicon : "",
      domain: getDomain(link),
      type: suggestType(link)
    });
  }
  return { candidates: [...candidates.values()], invalid, repeated };
}

function parseImportedUrls(text) {
  const entries = text.split(/\r?\n/).map((line, index) => ({ link: line.trim(), number: index + 1 }))
    .filter(entry => entry.link);
  return {
    ...prepareCandidates(entries),
    invalidLines: entries.filter(entry => !isWebLink(entry.link)).map(entry => entry.number)
  };
}

async function captureActivePage(includeLinks, includeExcerpt = false) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!isWebLink(tab?.url)) throw new Error("Ouvre une page Web en HTTP ou HTTPS.");
  const fallback = { title: tab.title || tab.url, link: tab.url, favicon: tab.favIconUrl || "" };
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id }, func: extractPageData, args: [includeLinks, includeExcerpt]
    });
    if (result?.link !== tab.url) throw new Error("Page changed");
    return { ...fallback, ...result, title: result.title || fallback.title, favicon: result.favicon || fallback.favicon };
  } catch {
    if (includeLinks) throw new Error("Chrome ne permet pas de lire les liens de cette page.");
    return fallback;
  }
}
