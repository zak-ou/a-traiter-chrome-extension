const cardKeyPrefix = "card:";
const analysisPrefix = "ai:analysis:";
const capturePausedKey = "capturePaused";
const resourceSchemaVersion = 2;

function readResource(card) {
  // Unversioned cards already have the required identity and capture fields.
  const web = isWebLink(card.link);
  const linkFields = web ? {kind:"LINK", manuallyEditedFields:card.manuallyEditedFields || ["title","description","summary","type","collectionId","tagIds","language","difficulty"]} : {};
  if (card.schemaVersion >= resourceSchemaVersion) return web ? {...card, ...linkFields} : card;

  return {
    originalTitle: card.title,
    improvedTitle: "",
    description: "",
    summary: "",
    collectionId: null,
    tagIds: [],
    language: null,
    difficulty: null,
    priority: null,
    favorite: false,
    keyConcepts: [],
    updatedAt: null,
    lastViewedAt: null,
    aiStatus: "not_analyzed",
    ...card,
    domain: getDomain(card.link),
    status: { pending: "INBOX", done: "COMPLETED" }[card.status] || card.status || "INBOX",
    ...linkFields,
    schemaVersion: resourceSchemaVersion
  };
}

function isWebLink(value) {
  if (!URL.canParse(value)) return false;
  const { protocol } = new URL(value);
  return protocol === "https:" || protocol === "http:";
}

function resourceFavicon(card) {
  if (!isWebLink(card.link) || !isWebLink(card.favicon)) return "";
  const page = new URL(card.link);
  const icon = new URL(card.favicon);
  return icon.protocol === "https:" && page.origin === icon.origin && !icon.username && !icon.password ? icon.href : "";
}

function getDomain(link) {
  return isWebLink(link) ? new URL(link).hostname : "";
}

function newCard(details) {
  return readResource({
    type: "OTHER",
    note: "",
    link: "",
    ...details,
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    status: details.status || "INBOX"
  });
}

async function writeLocalLibrary(entries) {
  try {
    await chrome.storage.local.set(entries);
  } catch (error) {
    if (/quota|QUOTA_BYTES/i.test(error?.message || "")) {
      throw new Error("Quota du stockage local atteint. Exporte la bibliothèque avant de libérer de l’espace.",{cause:error});
    }
    throw error;
  }
}

async function writeCard(card) {
  const [resource] = await writeCards([card]);
  return resource;
}

async function writeCards(cards) {
  const updatedAt = Date.now();
  const resources = cards.map(card => ({ ...readResource(card), domain: getDomain(card.link), updatedAt }));
  if (resources.length) {
    await writeLocalLibrary(Object.fromEntries(resources.map(card => [cardKeyPrefix + card.id, card])));
  }
  return resources;
}
