const cardKeyPrefix = "card:";
const capturePausedKey = "capturePaused";
const resourceSchemaVersion = 1;

function readResource(card) {
  // Unversioned cards already have the required identity and capture fields.
  if (card.schemaVersion >= resourceSchemaVersion) return card;

  return {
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
    schemaVersion: resourceSchemaVersion
  };
}

function isWebLink(value) {
  if (!URL.canParse(value)) return false;
  const { protocol } = new URL(value);
  return protocol === "https:" || protocol === "http:";
}

function newCard({ title, type = "Autre", note = "", link = "" }) {
  return readResource({
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    status: "pending",
    title,
    type,
    note,
    link
  });
}

async function writeCard(card) {
  const resource = { ...readResource(card), updatedAt: Date.now() };
  await chrome.storage.local.set({ [cardKeyPrefix + resource.id]: resource });
  return resource;
}
