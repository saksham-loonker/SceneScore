const fs=require("fs"),path=require("path"),crypto=require("crypto");
const {pathToFileURL}=require("url");
const root=path.resolve(__dirname,"..");
function track(overrides={}){
 return {id:"t-neutral",title:"TEST FIXTURE",creator:"Test fixture author",sourceUrl:"https://example.org/test-fixture",
 licence:"CC0-1.0",licenceUrl:"https://creativecommons.org/publicdomain/zero/1.0/",attribution:"Test fixture only",
 modifications:[],moods:["neutral"],intensity:0.3,instrumental:true,relativeAudioPath:"fixture.wav",sha256:"a".repeat(64),
 durationSeconds:1,enabled:true,verification:{status:"approved",evidenceUrl:"https://example.org/test-evidence",
 reviewedAt:"2026-10-19T00:00:00.000Z",reviewedBy:"test reviewer",licenceNotice:"Test fixture; no production licence claim"},...overrides};
}
function wav(seconds=1,frequency=220){
 const b=Buffer.alloc(44+16000*seconds*2);b.write("RIFF");b.writeUInt32LE(b.length-8,4);b.write("WAVEfmt ",8);
 b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(16000,24);b.writeUInt32LE(32000,28);
 b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write("data",36);b.writeUInt32LE(b.length-44,40);
 for(let i=0;i<16000*seconds;i++)b.writeInt16LE(Math.round(Math.sin(i*2*Math.PI*frequency/16000)*5000),44+i*2);return b;
}
function temporary(){
 const base=path.join(root,".test-tmp");fs.mkdirSync(base,{recursive:true});const dir=fs.mkdtempSync(path.join(base,"test-"));
 return {dir,cleanup(){const actual=path.resolve(dir);if(!actual.startsWith(path.resolve(base)+path.sep))throw new Error("Unsafe test cleanup");fs.rmSync(actual,{recursive:true,force:true});}};
}
function install(store,rows=[{id:"t-neutral",moods:["neutral"],frequency:220},{id:"t-warm",moods:["warm"],frequency:440}]){
 const tracks=rows.map(({frequency,...overrides})=>{const data=wav(1,frequency);const hash=crypto.createHash("sha256").update(data).digest("hex");
 const t=track({...overrides,sha256:hash,relativeAudioPath:hash+".wav"});fs.mkdirSync(store.audioDir,{recursive:true});fs.writeFileSync(path.join(store.audioDir,t.relativeAudioPath),data);return t;});
 fs.writeFileSync(store.manifestPath,JSON.stringify({schemaVersion:1,tracks}));return tracks;
}
function web(file){return import(pathToFileURL(path.join(root,".test-build",file+".js")).href);}
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};}
module.exports={track,wav,temporary,install,web,deferred,root};
