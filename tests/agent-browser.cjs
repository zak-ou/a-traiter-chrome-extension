// Assistant dashboard smoke test with mock Chrome storage and AIService.
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { spawnSync } = require("node:child_process");
const { pathToFileURL } = require("node:url");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "organizer-"));
const root = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(root, "library.html"), "utf8");
const init = `<base href="${pathToFileURL(root).href}/"><script>
const db={"library:catalog":{collections:[{id:"a",name:"Spring",parentId:null}],tags:[]},
"card:b":{id:"b",title:"Spring Boot",summary:"Framework Java",note:"private",link:"https://example.com"}};
chrome.storage={local:{get:async()=>structuredClone(db),set:async data=>Object.assign(db,structuredClone(data))},onChanged:{addListener(){}}};
let turn=0;
chrome.runtime={onMessage:{addListener(){},removeListener(){}},sendMessage:async request=>{
 if(request.type==="AI_GET_SETTINGS")return {ok:true,data:{settings:{enabled:true,model:"test"},hasPermission:true,hasKey:true}};
 const decisions=[{name:"create_collection",args:{name:"AWS"}},{answer:"Plan prêt."},{name:"retrieve_knowledge",args:{}},{answer:"Framework Java",sourceIds:["b"]}];
 return {ok:true,data:{decision:decisions[turn++]}};
}};
window.onerror=message=>document.title="ERROR "+message;
window.confirm=()=>true;
window.addEventListener("load",async()=>{
 const ticker=setInterval(()=>{},1);
 const until=async fn=>{for(let i=0;i<2000;i++){if(fn())return;await new Promise(r=>setTimeout(r,20))}throw Error(document.getElementById("agent-status").textContent||"timeout")};
 try{
  await document.getElementById("open-agent").onclick();
  document.getElementById("agent-input").value="Crée AWS";
  document.getElementById("agent-form").dispatchEvent(new Event("submit",{cancelable:true}));
  const find=label=>[...document.querySelectorAll("#agent-thread button")].find(b=>b.textContent===label);
  await until(()=>find("Exécuter les actions cochées")&&document.getElementById("agent-stop").hidden);
  if(db["library:catalog"].collections.some(c=>c.name==="AWS"))throw Error("write before approval");
  await find("Tout sélectionner").onclick();
  await find("Exécuter les actions cochées").onclick();
  await until(()=>db["library:catalog"].collections.some(c=>c.name==="AWS"));
  await until(()=>document.getElementById("agent-stop").hidden);
  selectedResources.add("b");
  await document.getElementById("bulk-ask").onclick();
  document.getElementById("agent-input").value="Résume cette fiche";
  document.getElementById("agent-form").dispatchEvent(new Event("submit",{cancelable:true}));
  await until(()=>document.querySelector('#agent-thread a[href="https://example.com"]'));
  if(!document.title.startsWith("ERROR"))document.title="AGENT_PASS";
 }catch(e){document.title+=" "+e.message}finally{clearInterval(ticker)}
});
</script>`;
try {
  const file = path.join(tmp, "test.html");
  fs.writeFileSync(file, html.replace("<head>", "<head>" + init));
  const result = spawnSync(
    process.env.CHROME_BIN || "C:/Program Files/Google/Chrome/Application/chrome.exe",
    [
      "--headless",
      "--disable-gpu",
      "--no-first-run",
      "--disable-background-networking",
      "--allow-file-access-from-files",
      "--user-data-dir=" + tmp,
      "--virtual-time-budget=350000",
      "--dump-dom",
      pathToFileURL(file).href,
    ],
    { encoding: "utf8", timeout: 30000, windowsHide: true },
  );
  if (result.error) throw result.error;
  const title = result.stdout.match(/<title>(.*?)<\/title>/)?.[1];
  console.log(title, result.stdout.match(/<p id="agent-status".*?<\/p>/)?.[0]);
  if (title !== "AGENT_PASS") {
    console.log(result.stdout.split('id="agent-thread"').pop().slice(0, 1200));
    process.exitCode = 1;
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
}
