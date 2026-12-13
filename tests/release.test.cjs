const assert=require("node:assert/strict");
const test=require("node:test");
const vm=require("node:vm");
const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto").webcrypto;

function fixture(data={}) {
  const local=structuredClone(data);
  const window=vm.createContext({crypto,URL,TextEncoder,chrome:{storage:{local:{
    get:async k=>structuredClone(k?{[k]:local[k]}:local),
    set:async changes=>Object.assign(local,structuredClone(changes))
  }}}});
  for(const file of ["card-storage","resource-manager","library-store","library-backup","recent-links"]){
    vm.runInContext(fs.readFileSync(path.join(__dirname,"..",file+".js"),"utf8"),window);
  }
  return {local,window};
}

test("round-trip preserves notes, favorites, archives, metadata and catalog while excluding credentials",async()=>{
  const existing={
    "ai:groq-key":"gsk_SAMPLE_KEY_0123456789",
    "library:catalog":{version:1, collections:[{id:"c",name:"Cours",parentId:null}],tags:[{id:"t",name:"JS",normalizedName:"js"}]},
    "card:a":{id:"a",title:"Module",link:"https://example.com/doc?id=3&token=hidden",tagIds:["t"],collectionId:"c",
      favorite:true,status:"ARCHIVED",note:"Ma note. API key: gsk_SAMPLE_KEY_0123456789",createdAt:100,
      metadataSources:{page:{title:"Titre original"}}}
  };
  const exporter=fixture(existing);
  const backup=await exporter.window.exportLibraryBackup();
  const serialized=JSON.stringify(backup);
  assert.doesNotMatch(serialized,/gsk_|hidden|ai:groq-key/);
  const importer=fixture();
  const validated=importer.window.parseLibraryBackup(serialized);
  const {signature,summary}=await importer.window.prepareLibraryImport(validated,"skip");
  assert.equal(summary.resources,1);
  await importer.window.applyLibraryImport(validated,"skip",signature);
  const card=importer.local["card:a"];
  assert.equal(card.note,"Ma note. API key: [secret masqué]");
  assert.equal(card.favorite,true);
  assert.equal(card.status,"ARCHIVED");
  assert.equal(card.link,"https://example.com/doc?id=3");
  assert.equal(card.collectionId,"c");
  assert.equal(card.tagIds[0],"t");
  assert.equal(card.metadataSources.page.title,"Titre original");
});

test("validates import, repairs missing references and checks duplicate strategies and stale preview",async()=>{
  const f=fixture({"card:a":{id:"a",title:"Initial",link:"https://example.com/",note:"Préserver"}});
  const data={format:"a-traiter-library",version:1,tags:[],collections:[],resources:[
    {id:"a",title:"Copie",link:"https://example.com/?utm_source=test",collectionId:"missing",tagIds:["unknown"]},
    {id:"new",title:"Ancien",link:"javascript:alert(1)"}
  ]};
  const backup=f.window.parseLibraryBackup(JSON.stringify(data));
  assert.equal((await f.window.prepareLibraryImport(backup,"skip")).summary.skipped,1);
  const {signature,summary}=await f.window.prepareLibraryImport(backup,"keep");
  assert.equal(summary.resources,2);
  assert.equal(summary.repairs,3);
  f.local["card:other"]={id:"other",link:"https://elsewhere.test"};
  await assert.rejects(f.window.applyLibraryImport(backup,"keep",signature),/changé/);
  delete f.local["card:other"];
  await f.window.applyLibraryImport(backup,"keep",signature);
  assert.equal(f.local["card:a"].note,"Préserver");
  assert.equal(f.window.isWebLink(f.local["card:new"].link),false);
  assert.equal(f.local["card:new"].privatePage,true);
  assert.throws(()=>f.window.parseLibraryBackup("{}"),/format/i);
  const cycle={...backup,collections:[{id:"c",name:"Cycle",parentId:"c"}]};
  await assert.rejects(f.window.prepareLibraryImport(cycle,"skip"),/circulaire/);
});

test("incremental popup state ignores private-field updates and orders five links after archive",()=>{
  const {window}=fixture();
  const model=window.createRecentLinks();
  for(let i=0;i<12;i++) assert.equal(model.apply("card:"+i,{id:String(i),link:"https://example.com/"+i,createdAt:i}),true);
  assert.equal(model.apply("card:11",{id:"11",link:"https://example.com/11",createdAt:11,note:"Ignore"}),false);
  assert.equal(model.apply("ai:usage",{}),false);
  model.apply("card:11",{id:"11",link:"https://example.com/11",createdAt:11,status:"ARCHIVED"});
  assert.deepEqual(Array.from(model.latest(),card=>card.id),["10","9","8","7","6"]);
  model.apply("card:10",undefined);
  assert.equal(model.latest()[0].id,"9");
});
