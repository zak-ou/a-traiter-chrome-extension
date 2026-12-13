// Smoke test with an isolated Chrome profile and mock extension storage.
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
"card:b":{id:"b",title:"Spring Boot",note:"private",link:"https://example.com"}};
chrome.storage={local:{get:async()=>structuredClone(db),set:async data=>Object.assign(db,structuredClone(data))},onChanged:{addListener(){}}};
chrome.runtime={sendMessage:async()=>({ok:true,data:{}})};
window.onerror=message=>document.title="ERROR "+message;
window.confirm=()=>true;
window.addEventListener("load",async()=>{
 const tick=setInterval(()=>{},1);
 const click=id=>document.getElementById(id).onclick();
 const find=label=>[...document.querySelectorAll("#organizer button")].find(b=>b.textContent===label).onclick();
 const until=async fn=>{for(let i=0;i<5000;i++){if(fn())return;await new Promise(r=>setTimeout(r,20))}throw Error(document.querySelector("#org-status").textContent||"timeout")};
 try{
 await click("open-organizer");await until(()=>document.querySelector("#organizer").open);
 await click("org-start");await until(()=>document.querySelector(".org-stat"));
 for(const b of document.querySelectorAll("#org-nav button"))b.click();
 find("Suggestions");find("Accepter tout");await find("Appliquer les changements approuvés");
 await until(()=>db["card:b"].collectionId==="a");
 await find("Annuler les changements compatibles");await until(()=>db["card:b"].collectionId===null);
 if(db["card:b"].note==="private"&&!document.title.startsWith("ERROR"))document.title="ORGANIZER_PASS";
 }catch(e){document.title+=" "+e.message}finally{clearInterval(tick)}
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
  console.log(title, result.stdout.match(/<p id="org-status".*?<\/p>/)?.[0]);
  if (title !== "ORGANIZER_PASS") {
    console.log(result.stdout.split('id="org-results"').pop().slice(0, 1200));
    process.exitCode = 1;
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
}
