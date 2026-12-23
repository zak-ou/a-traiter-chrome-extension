const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const {spawn} = require("node:child_process");
const {once} = require("node:events");
const {setTimeout: delay} = require("node:timers/promises");

const root = path.resolve(process.argv[2] || path.join(__dirname,".."));
const profile = fs.mkdtempSync(path.join(os.tmpdir(),"a-traiter-release-"));
const chrome = spawn(process.env.CHROME_BIN || "C:/Program Files/Google/Chrome/Application/chrome.exe", [
  "--headless=new","--no-first-run","--disable-background-networking","--disable-gpu",
  "--remote-debugging-pipe","--enable-unsafe-extension-debugging","--user-data-dir="+profile,"about:blank"
],{stdio:["ignore","ignore","pipe","pipe","pipe"],windowsHide:true});
let sequence=0,wire="",diagnostics="";
const requests=new Map();
chrome.stderr.on("data",chunk=>{diagnostics=(diagnostics+chunk).slice(-2000);});
chrome.stdio[4].setEncoding("utf8");
chrome.stdio[4].on("data",chunk=>{
  wire+=chunk;
  let index;
  while((index=wire.indexOf("\0"))>=0){
    const value=JSON.parse(wire.slice(0,index));
    wire=wire.slice(index+1);
    const callback=requests.get(value.id);
    if(callback) callback(value);
  }
});
function send(method,params={},sessionId) {
  return new Promise((resolve,reject)=>{
    const id=++sequence;
    const timeout=setTimeout(()=>{requests.delete(id);reject(Error(method+" timed out. "+diagnostics));},7000);
    requests.set(id,result=>{
      clearTimeout(timeout);
      requests.delete(id);
      if(result.error) reject(Error(method+" · "+result.error.message));
      else resolve(result.result);
    });
    chrome.stdio[3].write(JSON.stringify({id,method,params,sessionId})+"\0",error=>{
      if(error) {clearTimeout(timeout);requests.delete(id);reject(error);}
    });
  });
}
async function tab(url) {
  const {targetId}=await send("Target.createTarget",{url});
  const {sessionId}=await send("Target.attachToTarget",{targetId,flatten:true});
  await send("Emulation.setDeviceMetricsOverride",{width:1280,height:800,deviceScaleFactor:1,mobile:false},sessionId);
  return sessionId;
}
async function evaluate(sessionId,expression) {
  const result=await send("Runtime.evaluate",{expression,awaitPromise:true,returnByValue:true},sessionId);
  if(result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);
  return result.result.value;
}
async function waitFor(session,expression) {
  for(let i=0;i<60;i++) {
    try {if(await evaluate(session,expression)) return;} catch {}
    await delay(80);
  }
  throw Error("Condition indisponible · "+expression);
}

(async()=>{
  const {product}=await send("Browser.getVersion");
  const {id}=await send("Extensions.loadUnpacked",{path:root});
  const base="chrome-extension://"+id+"/";
  const popup=await tab(base+"popup.html");
  await waitFor(popup,"document.querySelector('#recent')?.textContent.includes('Aucun lien')");
  assert.equal(await evaluate(popup,"chrome.runtime.id"),id);
  assert.equal(await evaluate(popup,"chrome.action.getPopup({})"),base+"popup.html");
  await waitFor(popup,"!document.querySelector('#open-side-panel').disabled");
  assert.equal(await evaluate(popup,"chrome.permissions.getAll().then(p=>(p.origins||[]).includes('https://api.groq.com/*'))"),false);
  const library=await tab(base+"library.html");
  await waitFor(library,"document.getElementById('library-message')?.textContent === ''");
  assert.equal(await evaluate(library,"document.querySelector('#view-title').textContent"),"Toutes les ressources");
  assert.equal(await evaluate(library,"document.querySelector('.browse-options').open"),false);
  assert.equal(await evaluate(library,"document.querySelector('#library-tools').open"),false);
  assert.equal(await evaluate(library,"document.querySelector('#selection-actions').hidden"),true);
  await evaluate(library,`(() => {
    document.querySelector("#library-tools > summary").click();
    document.getElementById("open-palette").click();
  })()`);
  assert.equal(await evaluate(library,"document.querySelector('#command-palette').open && !document.querySelector('#library-tools').open"),true);
  await evaluate(library,"document.querySelector('#command-palette').close()");
  const panel=await tab(base+"side-panel.html");
  await waitFor(panel,"document.getElementById('status')?.textContent.includes('Aucune ressource')");
  assert.equal(await evaluate(panel,"chrome.sidePanel.getOptions({}).then(options => options.path)"),"side-panel.html");
  await waitFor(panel,"chrome.sidePanel.getPanelBehavior().then(options => !options.openPanelOnActionClick)");
  const created=await evaluate(popup,`chrome.runtime.sendMessage({type:"CAPTURE_LINKS",links:[
    {url:"https://developer.chrome.com/docs/extensions/",source:"PASTED_URL",pageMetadata:{title:"Extensions Chrome"}},
    {url:"https://developer.mozilla.org/fr/docs/Web/JavaScript",source:"MULTIPLE_URLS",pageMetadata:{title:"JavaScript · MDN"}},
    {url:"https://developer.chrome.com/docs/extensions/?utm_source=test",source:"PASTED_URL"}
  ]})`);
  assert.equal(created.ok,true);
  assert.equal(created.items[2].duplicate,true);
  await waitFor(library,"document.querySelector('#library-resources input[type=checkbox]')");
  assert.deepEqual(await evaluate(library,`(() => {
    const first = document.querySelector("#library-resources input[type=checkbox]");
    const actions = document.querySelector("#selection-actions");
    first.click();
    const showsActions = !actions.hidden;
    first.click();
    return {showsActions, hidesActions: actions.hidden};
  })()`),{showsActions:true,hidesActions:true});
  await waitFor(popup,"document.querySelectorAll('#recent li').length===2");
  await waitFor(panel,"document.querySelector('.folder-name')?.textContent === 'Sans collection'");
  assert.equal(await evaluate(panel,`(() => {
    document.querySelector("summary").click();
    const search = document.getElementById("search");
    search.value = "javascript";
    search.dispatchEvent(new Event("input"));
    return [...document.querySelectorAll(".resource")].map(link => link.href);
  })()`).then(links => links.length),1);
  await evaluate(panel,`chrome.storage.local.set({"library:catalog":{
    version:1, collections:[
      {id:"panel-root",name:"Études",parentId:null,sortOrder:0},
      {id:"panel-child",name:"Références",parentId:"panel-root",sortOrder:0}
    ], tags:[]
  }})`);
  await evaluate(panel,`(async () => {
    const entries = await chrome.storage.local.get(null);
    const [key, card] = Object.entries(entries).find(([, item]) => item?.title === "JavaScript · MDN");
    await chrome.storage.local.set({[key]: {...card, collectionId:"panel-child"}});
  })()`);
  await waitFor(panel,"document.querySelector('.location')?.textContent === 'Études / Références'");
  await evaluate(panel,`(() => {
    const search = document.getElementById("search");
    search.value = "";
    search.dispatchEvent(new Event("input"));
  })()`);
  assert.equal(await evaluate(panel,"document.querySelector('.folder .folder .folder-name').textContent"),"Références");
  assert.equal(await evaluate(panel,"document.querySelector('.folder .count').textContent"),"(1)");
  await evaluate(library,`(async () => {
    const state = await readLibrary();
    const card = state.resources.find(item => item.title === "Extensions Chrome");
    await chrome.storage.local.set({[analysisPrefix + card.id]: {
      resourceId: card.id,
      result: {
        id: "panel-ai-fixture", promptVersion: analysisPromptVersion,
        sourceFingerprint: await analysisHash([analysisMetadata(card), card.extractedContent || ""]),
        analysis: {suggestedCollection:{proposedPath:["Études","Navigateurs","Extensions"]}}
      }
    }});
  })()`);
  const knownTargets=new Set((await send("Target.getTargets")).targetInfos.map(target=>target.targetId));
  await evaluate(panel,`(() => {
    document.querySelector('input[aria-label="Sélectionner Extensions Chrome"]').click();
    document.getElementById("classify").click();
  })()`);
  let classificationTarget;
  for(let i=0;i<60 && !classificationTarget;i++){
    const {targetInfos}=await send("Target.getTargets");
    classificationTarget=targetInfos.find(target=>!knownTargets.has(target.targetId) && target.url.startsWith(base+"library.html"));
    if(!classificationTarget) await delay(80);
  }
  assert.ok(classificationTarget,"Le panneau ouvre l’aperçu de la sélection");
  const {sessionId:classification}=await send("Target.attachToTarget",{targetId:classificationTarget.targetId,flatten:true});
  await waitFor(classification,"document.querySelector('#organizer').open && document.querySelector('#org-results').textContent.includes('Créer la collection et y ranger les fiches')");
  assert.ok(await evaluate(classification,"document.querySelector('#org-results details').textContent.includes('Études / Navigateurs / Extensions')"));
  const placement=`readLibrary().then(state => Object.fromEntries(state.resources.map(card => [card.title, card.collectionId])))`;
  assert.equal((await evaluate(classification,placement))["Extensions Chrome"],null);
  await evaluate(classification,`(() => {
    window.confirm = () => true;
    const buttons = () => [...document.querySelectorAll("#org-results button")];
    buttons().find(button => button.textContent === "Accepter tout").click();
    buttons().find(button => button.textContent === "Appliquer les changements approuvés").click();
  })()`);
  await waitFor(classification,"document.querySelector('#org-status').textContent === 'Changements appliqués.'");
  const classified=await evaluate(classification,placement);
  assert.ok(classified["Extensions Chrome"]);
  assert.equal(await evaluate(classification,`readLibrary().then(state => {
    const card = state.resources.find(item => item.title === "Extensions Chrome");
    return pathTo(state.collections, card.collectionId).map(item => item.name).join(" / ");
  })`),"Études / Navigateurs / Extensions");
  assert.equal(classified["JavaScript · MDN"],"panel-child");
  const legacy=await evaluate(library,`(async()=>{
    await chrome.storage.local.set({"card:legacy-demo":{id:"legacy-demo",title:"Guide Web",link:"https://example.com/",
      note:"Exemple de note",createdAt:100,tags:["Web"],status:"done"}});
    await migrateLibraryTags();
    return await resourceManager.get("legacy-demo");
  })()`);
  assert.equal(legacy.note,"Exemple de note");
  assert.equal(legacy.status,"COMPLETED");
  assert.equal(legacy.tagIds.length,1);
  const backup=await evaluate(library,`(async()=>{
    const exported=await exportLibraryBackup();
    const validated=parseLibraryBackup(JSON.stringify(exported));
    return (await prepareLibraryImport(validated,"skip")).summary;
  })()`);
  assert.equal(backup.skipped,3);
  assert.equal(backup.resources,0);
  await send("Page.reload",{},library);
  await waitFor(library,"typeof resourceManager !== 'undefined' && document.getElementById('library-message')?.textContent === ''");
  assert.equal(await evaluate(library,'resourceManager.get("legacy-demo").then(card=>card.note)'),"Exemple de note");
  if(process.env.STORE_SCREENSHOTS){
    const out=path.resolve(process.env.STORE_SCREENSHOTS);
    fs.mkdirSync(out,{recursive:true});
    await evaluate(library,'navigate("all")');
    await delay(200);
    const screenshot=await send("Page.captureScreenshot",{format:"png",fromSurface:true},library);
    fs.writeFileSync(path.join(out,"bibliotheque.png"),Buffer.from(screenshot.data,"base64"));
    await evaluate(library,'document.getElementById("open-agent").onclick()');
    await delay(200);
    const assistant=await send("Page.captureScreenshot",{format:"png",fromSurface:true},library);
    fs.writeFileSync(path.join(out,"assistant.png"),Buffer.from(assistant.data,"base64"));
    const icon=fs.readFileSync(path.join(root,"icon-128.png")).toString("base64");
    const tileMarkup='<meta charset=utf-8><style>body{margin:0;background:#f6f8fa;color:#1f2328;font:16px system-ui;display:grid;place-items:center;height:100vh}main{text-align:center}img{width:76px;height:76px}h1{font-size:38px;margin:6px 0}p{margin:0;color:#59636e}</style><main><img alt="" src="data:image/png;base64,'+icon+'"><h1>À traiter</h1><p>Votre bibliothèque de liens</p></main>';
    const tile=await tab("data:text/html;base64,"+Buffer.from(tileMarkup).toString("base64"));
    await send("Emulation.setDeviceMetricsOverride",{width:440,height:280,deviceScaleFactor:1,mobile:false},tile);
    await waitFor(tile,"document.images[0]?.complete");
    const promo=await send("Page.captureScreenshot",{format:"png",fromSurface:true},tile);
    fs.writeFileSync(path.join(out,"promo-440x280.png"),Buffer.from(promo.data,"base64"));
  }
  console.log("RELEASE_CHROME_PASS",product);
})().catch(error=>{console.error(error.message);process.exitCode=1;}).finally(async()=>{
  const exit=once(chrome,"exit").catch(()=>{});
  if(chrome.exitCode===null) chrome.kill();
  await Promise.race([exit,delay(1500)]);
  for (const pipe of chrome.stdio) pipe?.destroy();
  try {fs.rmSync(profile,{recursive:true,force:true,maxRetries:4});} catch {}
});
