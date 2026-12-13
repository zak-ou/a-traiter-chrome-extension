const fs=require("node:fs");
const vm=require("node:vm");
const path=require("node:path");
const {performance}=require("node:perf_hooks");
const root=path.resolve(__dirname,"..");
const context=vm.createContext({URL,structuredClone,performance});
for(const file of ["card-storage.js","recent-links.js"]) vm.runInContext(fs.readFileSync(path.join(root,file),"utf8"),context);
const result=[];
for(const n of [100,1000,5000]){
  const store={};
  for(let i=0;i<n;i++){
    store["card:"+i]={id:String(i),title:"Lien "+i,link:"https://example.org/"+i,createdAt:i,
      schemaVersion:2,status:"INBOX",note:"Texte ".repeat(45)};
    store["ai:analysis:"+i]={result:{analysis:{summary:"Résumé ".repeat(30)}}};
  }
  context.store=store;
  const report=vm.runInContext(`
    (() => {
      function before(){
        const entries=structuredClone(store);
        return Object.entries(entries).filter(([k,v])=>k.startsWith(cardKeyPrefix)&&v)
          .map(([,v])=>readResource(v)).filter(c=>isWebLink(c.link)&&c.status!=="ARCHIVED")
          .sort((a,b)=>b.createdAt-a.createdAt).slice(0,5).map(c=>c.id).join(",");
      }
      const selected=createRecentLinks();
      function readFive(model){
        const recent=model.latest();
        structuredClone(recent.map(card=>store[analysisPrefix+card.id]));
        return recent.map(c=>c.id).join(",");
      }
      function initialize(model){
        const entries=structuredClone(Object.fromEntries(Object.entries(store).filter(([key])=>key.startsWith(cardKeyPrefix))));
        for(const [key,value] of Object.entries(entries)) model.apply(key,value);
        return readFive(model);
      }
      const expected=before();
      if(initialize(selected)!==expected) throw Error("Recent list mismatch");
      const samples=[[],[],[]];
      for(let i=0;i<21;i++){
        const key="card:0",next={...store[key],title:"Update "+i};
        store[key]=next;
        let start=performance.now();
        before();
        samples[0].push(performance.now()-start);
        start=performance.now();
        initialize(createRecentLinks());
        samples[1].push(performance.now()-start);
        start=performance.now();
        selected.apply(key,structuredClone(next));
        readFive(selected);
        samples[2].push(performance.now()-start);
      }
      return samples.map(samples=>Number(samples.sort((a,b)=>a-b)[10].toFixed(2)));
    })()
  `,context);
  result.push({cards:n,beforeMs:report[0],openingAfterMs:report[1],updateAfterMs:report[2]});
}
console.table(result);
