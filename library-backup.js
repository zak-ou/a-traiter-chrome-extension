const backupVersion = 1;
const backupMaxBytes = 10 * 1024 * 1024;
const backupKinds = ["collections", "tags", "resources"];
const backupTextFields = ["title","originalTitle","improvedTitle","note","description","summary","language",
  "difficulty","mainSubject","subjectDomain","usefulness","favicon","openGraphTitle","openGraphDescription",
  "openGraphImage","siteName","extractedContent","metadataStatus","captureSource"];
const backupArrayFields = ["tagIds","tags","keyConcepts","technologies","manuallyEditedFields"];

function backupRedact(value) {
  return value.replace(/(\b(?:password|mot de passe|api[_ -]?key|token|secret|cookie|authorization)\s*[:=]\s*)(?:Bearer\s+[^\s,;]+|\[[^\]\n]+\]|[^\s,;]+)/gi,"$1[secret masqué]")
    .replace(/\bBearer\s+(?!\[)[^\s,;]+/gi,"Bearer [secret masqué]")
    .replace(/\bgsk_[a-z0-9_-]{12,}\b/gi,"[clé masquée]");
}

function backupUrl(value) {
  if (!isWebLink(value)) return typeof value === "string" ? backupRedact(value.slice(0,8192)) : "";
  const url = new URL(value);
  let changed = Boolean(url.username || url.password);
  url.username = "";
  url.password = "";
  for (const key of [...url.searchParams.keys()]) {
    if (/token|password|signature|session|secret|credential|(?:^|_)key$/i.test(key) ||
        /\bgsk_[a-z0-9_-]{12,}\b/i.test(url.searchParams.get(key))) {
      url.searchParams.delete(key);
      changed = true;
    }
  }
  if (/token=|password=|secret=|gsk_/i.test(url.hash)) {
    url.hash = "";
    changed = true;
  }
  return backupRedact(changed ? url.href : value);
}

function backupResource(card) {
  const values = {id:card.id,link:backupUrl(card.link),type:resourceType(card.type),
    status:Object.hasOwn(resourceStatuses,card.status) ? card.status : "INBOX",
    favorite:Boolean(card.favorite),privatePage:Boolean(card.privatePage),
    createdAt:Number.isFinite(card.createdAt)?card.createdAt:0,
    collectionId:typeof card.collectionId==="string"?card.collectionId:null,
    extractedContentPartial:Boolean(card.extractedContentPartial)};
  for (const field of backupTextFields) {
    if (typeof card[field] === "string") {
      values[field] = ["favicon","openGraphImage"].includes(field) ? backupUrl(card[field]) : backupRedact(card[field]);
    }
  }
  for (const field of backupArrayFields) {
    if (Array.isArray(card[field])) values[field] = card[field].filter(x=>typeof x==="string").map(backupRedact);
  }
  for(const field of ["priority","previousStatus","duplicateOf"]) {
    if(typeof card[field]==="string") values[field] = backupRedact(card[field]);
  }
  if (card.metadataSources?.page && typeof card.metadataSources.page === "object") {
    const page = {};
    for (const field of ["title","description","openGraphTitle","openGraphDescription","siteName","language","favicon","openGraphImage"]) {
      const value=card.metadataSources.page[field];
      if (typeof value === "string") page[field]=["favicon","openGraphImage"].includes(field)?backupUrl(value):backupRedact(value);
    }
    values.metadataSources={page};
  }
  return values;
}

function backupCatalogItem(item,collection) {
  return {id:item.id,name:backupRedact(cleanName(item.name)),description:backupRedact(String(item.description||"")),
    color:validColor(item.color,collection?"#6366f1":"#22a06b"),createdAt:Number.isFinite(item.createdAt)?item.createdAt:0,
    ...(collection ? {parentId:item.parentId||null,icon:Object.hasOwn(collectionIcons,item.icon)?item.icon:"folder",
      sortOrder:Number.isFinite(item.sortOrder)?item.sortOrder:0} : {})};
}

async function exportLibraryBackup() {
  const state = await readLibrary();
  return {format:"a-traiter-library",version:backupVersion,exportedAt:new Date().toISOString(),
    collections:state.collections.map(item=>backupCatalogItem(item,true)),
    tags:state.tags.map(item=>backupCatalogItem(item,false)),
    resources:state.resources.map(backupResource)};
}

function parseLibraryBackup(text) {
  if(typeof text!=="string" || new TextEncoder().encode(text).byteLength>backupMaxBytes) throw Error("Fichier trop volumineux.");
  let data;
  try {data=JSON.parse(text);} catch {throw Error("Fichier JSON illisible.");}
  if(data?.format!=="a-traiter-library" || data.version!==backupVersion) throw Error("Format de sauvegarde non reconnu.");
  for(const kind of backupKinds) {
    const rows=data[kind];
    const ids=new Set();
    if(!Array.isArray(rows) || rows.length>20000) throw Error("Catalogue de sauvegarde invalide.");
    for(const row of rows) {
      if(!row || typeof row.id!=="string" || !row.id || row.id.length>120 || ids.has(row.id)) throw Error("Identifiant invalide ou dupliqué.");
      ids.add(row.id);
      if(kind==="resources") {
        if(typeof row.link!=="string" || row.link.length>8192) throw Error("Adresse de fiche invalide.");
        for(const key of backupTextFields) if(row[key]!=null && typeof row[key]!=="string") throw Error("Champ de fiche invalide.");
        for(const key of backupArrayFields) if(row[key]!=null && (!Array.isArray(row[key]) ||
          row[key].some(value=>typeof value!=="string"))) throw Error("Liste de fiche invalide.");
      } else if(typeof row.name!=="string" || !cleanName(row.name) || row.name.length>150 ||
        (row.parentId!=null && typeof row.parentId!=="string")) throw Error("Nom ou parent invalide.");
    }
  }
  return {collections:data.collections.map(item=>backupCatalogItem(item,true)),tags:data.tags.map(item=>backupCatalogItem(item,false)),
    resources:data.resources.map(backupResource)};
}

function previewLibraryImport(state,backup,strategy) {
  if(!["skip","keep"].includes(strategy)) throw Error("Stratégie inconnue.");
  const collections = [...state.collections],tags = [...state.tags];
  const collectionIds=new Map(),tagIds=new Map(),resourceIds=new Map();
  const reserved=new Set(state.resources.map(card=>card.id));
  const links=new Set(state.resources.map(card=>comparableUrl(card.link)).filter(Boolean));
  const summary={resources:0,skipped:0,conflicts:0,reused:0,collections:0,tags:0,repairs:0};
  const sourceCollections=new Map(backup.collections.map(item=>[item.id,item]));
  const visiting=new Set();
  function addCollection(id,depth=0) {
    if(collectionIds.has(id)) return collectionIds.get(id);
    if(visiting.has(id)||depth>200) throw Error("Hiérarchie de sauvegarde circulaire ou trop profonde.");
    visiting.add(id);
    const item=sourceCollections.get(id);
    const parentId=item.parentId && sourceCollections.has(item.parentId)?addCollection(item.parentId,depth+1):null;
    if(item.parentId&&!parentId) summary.repairs++;
    const same=collections.find(c=>c.parentId===parentId && normalizedName(c.name)===normalizedName(item.name));
    if(same) {
      collectionIds.set(id,same.id);
      summary.reused++;
    } else {
      const next={...item,id:collections.some(c=>c.id===id)?crypto.randomUUID():id,parentId};
      validateCollection(collections,next);
      collections.push(next);
      collectionIds.set(id,next.id);
      summary.collections++;
    }
    visiting.delete(id);
    return collectionIds.get(id);
  }
  for(const {id} of backup.collections) addCollection(id);
  for(const item of backup.tags) {
    const key=normalizedName(item.name);
    const existing=tags.find(tag=>normalizedName(tag.name)===key);
    if(existing) {tagIds.set(item.id,existing.id);summary.reused++;continue;}
    const id=tags.some(tag=>tag.id===item.id)?crypto.randomUUID():item.id;
    tagIds.set(item.id,id);
    tags.push({...item,id,normalizedName:key});
    summary.tags++;
  }
  const resources=[];
  for(const card of backup.resources) {
    const key=comparableUrl(card.link);
    const sameId=reserved.has(card.id);
    const duplicate=sameId || (key && links.has(key));
    if(duplicate) summary.conflicts++;
    if(duplicate && strategy==="skip") {summary.skipped++;continue;}
    const id=sameId?crypto.randomUUID():card.id;
    resourceIds.set(card.id,id);
    reserved.add(id);
    if(key) links.add(key);
    else if(card.link) summary.repairs++;
    const collectionId=collectionIds.get(card.collectionId)||null;
    const assignments=[...new Set((card.tagIds||[]).map(id=>tagIds.get(id)).filter(Boolean))];
    if(card.collectionId&&!collectionId) summary.repairs++;
    summary.repairs+=(card.tagIds||[]).length-assignments.length;
    resources.push(readResource({...card,id,collectionId,tagIds:assignments,privatePage:card.privatePage||!key,
      title:card.title||card.link||"Fiche sans titre",captureMethod:"backup"}));
  }
  for(const card of resources) {
    if(card.duplicateOf) {
      const target=resourceIds.get(card.duplicateOf);
      if(target && target!==card.id) card.duplicateOf=target;
      else {delete card.duplicateOf;summary.repairs++;}
    }
  }
  summary.resources=resources.length;
  return {summary,collections,tags,resources};
}

function importBackupSignature(state) {
  return JSON.stringify([state.collections,state.tags,state.resources.map(({id,link})=>[id,link]).sort()]);
}

async function prepareLibraryImport(backup,strategy) {
  const state=await readLibrary();
  return {summary:previewLibraryImport(state,backup,strategy).summary,signature:importBackupSignature(state)};
}

function applyLibraryImport(backup,strategy,signature) {
  return mutateLibrary((state,affected)=>{
    if(importBackupSignature(state)!==signature) throw Error("La bibliothèque a changé. Actualise l’aperçu.");
    const plan=previewLibraryImport(state,backup,strategy);
    state.collections=plan.collections;
    state.tags=plan.tags;
    for(const card of plan.resources) affected.add(card);
    return plan.summary;
  });
}
