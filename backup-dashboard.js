function openBackupImport() {
  const file = element("input");
  file.type = "file";
  file.accept = ".json,application/json";
  const strategy = choices([["skip","Ignorer les liens déjà présents"],["keep","Garder aussi une copie distincte"]]);
  const report = element("p");
  report.setAttribute("role","status");
  const submit = byId("dialog-submit");
  let backup, preview, generation = 0;
  let busy = false;

  async function prepare() {
    const current = ++generation;
    submit.disabled = true;
    preview = backup = null;
    report.textContent = "";
    try {
      if (!file.files[0]) return;
      if (file.files[0].size > backupMaxBytes) throw Error("Fichier trop volumineux.");
      const parsed = parseLibraryBackup(await file.files[0].text());
      const result = await prepareLibraryImport(parsed,strategy.value);
      if (current !== generation || !libraryDialog.open || byId("dialog-heading").textContent !== "Importer une sauvegarde") return;
      ({summary:preview} = result);
      backup = {data:parsed,signature:result.signature,strategy:strategy.value};
      report.textContent = [
        preview.resources+" fiches à ajouter",preview.skipped+" ignorées",preview.conflicts+" conflits",
        preview.collections+" collections à créer",preview.tags+" tags à créer",preview.reused+" entrées de catalogue réutilisées",
        preview.repairs+" références ou URL historiques à vérifier"
      ].join(" · ");
      submit.disabled = false;
    } catch (error) {
      if (current === generation) report.textContent = error.message;
    }
  }

  file.onchange = strategy.onchange = prepare;
  openDialog("Importer une sauvegarde",[
    field("Fichier JSON",file),field("En cas de doublon",strategy),report,
    element("p","Les fiches existantes sont conservées. Les collections et tags de même nom sont réutilisés.")
  ],async()=>{
    if (!backup || !preview || busy) throw Error("Prépare un aperçu avant l’import.");
    busy = true;
    try {
      const result = await applyLibraryImport(backup.data,backup.strategy,backup.signature);
      byId("library-message").textContent = result.resources+" fiches importées · "+result.skipped+" ignorées.";
    } catch (error) {
      if (/aperçu/.test(error.message)) await prepare();
      throw error;
    } finally {busy = false;}
  },"Importer les nouveaux éléments");
  submit.disabled = true;
}

async function downloadLibraryBackup() {
  const backup = await exportLibraryBackup();
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup,null,2)],{type:"application/json"}));
  const link = element("a");
  link.href = url;
  link.download = "a-traiter-"+backup.exportedAt.slice(0,10)+".json";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}

async function removeOrphanedAnalysisCache() {
  return serializeResourceWrite(async()=>{
    const entries = await chrome.storage.local.get(null);
    const orphans = Object.keys(entries).filter(key=>key.startsWith(analysisPrefix) &&
      !entries[cardKeyPrefix+key.slice(analysisPrefix.length)]);
    if (orphans.length) await chrome.storage.local.remove(orphans);
    return orphans.length;
  });
}
