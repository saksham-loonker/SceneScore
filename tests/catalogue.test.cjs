const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("fs"),path=require("path");
const {CatalogueStore}=require("../server/dist/catalogue/CatalogueStore"),{inspectAudio}=require("../server/dist/catalogue/audioMetadata");
const {track,wav,temporary,install}=require("./helpers.cjs");
test("imports are pending, ignore uploaded approval, and activate only after real local review",t=>{
 const temp=temporary();t.after(temp.cleanup);const store=new CatalogueStore(path.join(temp.dir,"manifest.json"));
 const input=track({relativeAudioPath:"mine.wav"});
 const imported=store.import({schemaVersion:1,tracks:[input]},new Map([["mine.wav",wav()]]));
 assert.equal(imported[0].verification.status,"pending");assert.equal(imported[0].verification.reviewedBy,null);assert.equal(store.eligible().length,0);
 assert.throws(()=>store.review(input.id,{approved:true,reviewedBy:"me",evidenceUrl:input.sourceUrl,licenceNotice:"CC0",confirmedInstrumental:false}));
 store.review(input.id,{approved:true,reviewedBy:"local reviewer",evidenceUrl:input.sourceUrl,licenceNotice:"Fixture rights reviewed",confirmedInstrumental:true});
 assert.equal(store.eligible().length,1);assert.equal(store.stats().cc0,1);
 assert(fs.readFileSync(path.join(temp.dir,"ATTRIBUTION.md"),"utf8").includes(input.attribution));
});
test("duplicate or broken imports preserve the previous catalogue",t=>{
 const temp=temporary();t.after(temp.cleanup);const store=new CatalogueStore(path.join(temp.dir,"manifest.json"));install(store);
 const before=fs.readFileSync(store.manifestPath,"utf8");
 assert.throws(()=>store.import({schemaVersion:1,tracks:[track()]},new Map()));
 assert.equal(fs.readFileSync(store.manifestPath,"utf8"),before);
 const rows=[track({id:"x",relativeAudioPath:"one.wav"}),track({id:"y",relativeAudioPath:"two.wav"})];
 assert.throws(()=>store.import({schemaVersion:1,tracks:rows},new Map([["one.wav",wav(1,770)],["two.wav",wav(1,770)]])));
 assert.equal(fs.readFileSync(store.manifestPath,"utf8"),before);
});
test("eligibility verifies actual hashes, metadata, licence mode and safe paths",t=>{
 const temp=temporary();t.after(temp.cleanup);const store=new CatalogueStore(path.join(temp.dir,"manifest.json"));
 const [a]=install(store);assert(store.isEligible(a));
 assert.equal(store.isEligible({...a,relativeAudioPath:"../manifest.json"}),false);
 const bytes=fs.readFileSync(store.resolve(a));bytes[100]^=255;fs.writeFileSync(store.resolve(a),bytes);assert.equal(store.isEligible(a),false);
 const by={...a,licence:"CC-BY-4.0",licenceUrl:"https://creativecommons.org/licenses/by/4.0/"};
 assert.equal(store.isEligible(by),false);
});
test("audio inspection rejects corrupt input and reports actual WAV duration",()=>{
 assert.equal(inspectAudio(wav(2)).durationSeconds,2);
 assert.throws(()=>inspectAudio(Buffer.alloc(100)));
 const bad=wav();bad.writeUInt32LE(99999999,40);assert.throws(()=>inspectAudio(bad));
});

test("a derived credits-file failure cannot remove committed imported audio",t=>{
 const temp=temporary();t.after(temp.cleanup);const store=new CatalogueStore(path.join(temp.dir,"manifest.json"));
 const write=fs.writeFileSync;
 t.mock.method(fs,"writeFileSync",function(file,...args){
   if(path.basename(String(file))==="ATTRIBUTION.md")throw new Error("Credits file is locked");
   return write.call(this,file,...args);
 });
 const rows=store.import({schemaVersion:1,tracks:[track({relativeAudioPath:"mine.wav"})]},new Map([["mine.wav",wav()]]));
 assert.equal(store.load().tracks.length,1);assert(fs.existsSync(store.resolve(rows[0])));assert.match(store.creditsWarning,/Catalogue saved/);
});
