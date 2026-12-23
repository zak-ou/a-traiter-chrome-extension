const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const {spawnSync} = require("node:child_process");
const {pathToFileURL} = require("node:url");

const temp = fs.mkdtempSync(path.join(os.tmpdir(),"link-popup-"));
const root = path.resolve(__dirname,"..");
const html = fs.readFileSync(path.join(root,"popup.html"),"utf8");
const init = `<base href="${pathToFileURL(root).href}/"><script>
const data = {};
const listeners = [];
chrome.storage = {local:{get:async()=>structuredClone(data),set:async values=>{
  Object.assign(data,values);
  for(const listener of listeners)listener(Object.fromEntries(Object.entries(values).map(([k,v])=>[k,{newValue:v}])),"local");
}},onChanged:{addListener:fn=>listeners.push(fn)}};
chrome.tabs = {query:async()=>[{id:1,url:"https://example.com",title:"Example"}]};
let openedPanel;
chrome.windows = {getCurrent:async()=>({id:42})};
chrome.sidePanel = {open:async options=>{openedPanel=options;}};
chrome.scripting = {executeScript:async()=>[{result:{link:"https://example.com",title:"Example"}}]};
chrome.runtime = {sendMessage:async({links})=>{
  const values={};
  for(const {url} of links)values["card:"+url]={id:url,title:url,link:url,createdAt:Date.now()};
  await chrome.storage.local.set(values);
  return {ok:true,items:links.map(link=>({id:link.url,url:link.url}))};
}};
window.onerror = message => document.title = "ERROR "+message;
window.addEventListener("load",async()=>{
  try{
    document.querySelector("#open-side-panel").click();
    if(openedPanel?.windowId!==42)throw Error("Panneau latéral non ouvert");
    await document.querySelector("#save-page").onclick();
    document.querySelector("#add-links").click();
    const urls = document.querySelector("#urls");
    urls.value = "https://example.org\\ninvalid\\nhttps://example.net";
    urls.oninput();
    await document.querySelector("#candidates button").onclick();
    await document.querySelector("#save-links").onclick();
    await new Promise(resolve=>setTimeout(resolve,80));
    if(!document.title.startsWith("ERROR") && document.querySelectorAll("#recent li").length===2 &&
       !document.querySelector("#import").open && document.querySelector("#feedback").textContent.includes("invalide"))
      document.title = "LINK_POPUP_PASS";
  }catch(error){document.title = "ERROR "+error.message}
});
</script>`;

try {
  const file = path.join(temp,"popup.html");
  fs.writeFileSync(file,html.replace("<head>","<head>"+init));
  const result = spawnSync(process.env.CHROME_BIN || "C:/Program Files/Google/Chrome/Application/chrome.exe",
    ["--headless","--disable-gpu","--no-first-run","--disable-background-networking","--allow-file-access-from-files",
     "--user-data-dir="+temp,"--virtual-time-budget=12000","--dump-dom",pathToFileURL(file).href],
    {encoding:"utf8",timeout:30000,windowsHide:true});
  if(result.error)throw result.error;
  const title = result.stdout.match(/<title>(.*?)<\/title>/)?.[1];
  console.log(title);
  if(title!=="LINK_POPUP_PASS")process.exitCode=1;
} finally {
  fs.rmSync(temp,{recursive:true,force:true,maxRetries:3});
}
