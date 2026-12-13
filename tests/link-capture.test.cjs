const assert = require("node:assert/strict");
const test = require("node:test");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto").webcrypto;

test("capture hors ligne, concurrence, sources et pause", async () => {
  const local = {"card:legacy":{id:"legacy",title:"Ancien",link:"https://example.net",note:"Privé"}};
  const context = vm.createContext({URL, crypto, chrome:{storage:{local:{
    get:async key=>structuredClone(key ? {[key]:local[key]} : local),
    set:async values=>Object.assign(local,structuredClone(values))
  }}}});
  for (const file of ["card-storage","resource-manager","library-store","preferences","metadata-extractor","link-capture"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname,"..",file+".js"),"utf8"),context);
  }
  const capture = context.captureLink;
  const [a,b] = await Promise.all([
    capture({url:"https://example.com/doc?id=1&utm_source=test",source:"ACTIVE_TAB",pageMetadata:{title:"Local"}}),
    capture({url:"https://example.com/doc?id=1",source:"SELECTED_LINK"})
  ]);
  assert.equal(a.id,b.id);
  assert.equal(Number(a.duplicate)+Number(b.duplicate),1);
  assert.equal(local["card:"+a.id].kind,"LINK");
  assert.equal((await capture({url:"https://example.com/doc?id=2",source:"OPEN_TABS"})).duplicate,false);
  await assert.rejects(capture({url:"file:///private",source:"PASTED_URL"}),/HTTP/);
  assert.equal((await capture({url:"https://example.org",source:"MULTIPLE_URLS"})).duplicate,false);
  assert.equal((await capture({url:"https://example.net",source:"PASTED_URL"})).id,"legacy");
  assert.equal(local["card:legacy"].note,"Privé");
  local.capturePaused = true;
  await assert.rejects(capture({url:"https://example.net/new",source:"PASTED_URL"}),/pause/);
});
