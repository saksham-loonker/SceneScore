const fs=require("fs"),path=require("path"),crypto=require("crypto");
require("ts-node").register({project:path.join(__dirname,"../server/tsconfig.json")});
const {config}=require("../server/src/config.ts");
const {CatalogueStore}=require("../server/src/catalogue/CatalogueStore.ts");
const {inspectAudio}=require("../server/src/catalogue/audioMetadata.ts");
const cfg=config(),store=new CatalogueStore(cfg.catalogueManifest,cfg.catalogueLicenceMode);
try {
 const mode=process.argv[2]||"verify";
 if(mode==="coverage"){console.log(JSON.stringify(store.stats(),null,2));process.exitCode=0;}
 else if(mode==="import"){
   const manifestFile=path.resolve(process.argv[3]||""),assetDir=path.resolve(process.argv[4]||path.dirname(manifestFile));
   const raw=JSON.parse(fs.readFileSync(manifestFile,"utf8"));const files=new Map();
   const base=fs.realpathSync(assetDir);
   for(const row of raw.tracks){const file=fs.realpathSync(path.resolve(base,row.relativeAudioPath));
     if(!file.startsWith(base+path.sep))throw new Error("Audio path escapes import directory");
     files.set(row.relativeAudioPath,fs.readFileSync(file));}
   const imported=store.import(raw,files);console.log(JSON.stringify({imported:imported.length,status:"pending"}));
 }else{
   const errors=[];
   for(const t of store.load().tracks){
     try{const bytes=fs.readFileSync(store.resolve(t)),meta=inspectAudio(bytes);
       if(crypto.createHash("sha256").update(bytes).digest("hex")!==t.sha256)throw new Error("SHA-256 mismatch");
       if(Math.abs(meta.durationSeconds-t.durationSeconds)>0.25)throw new Error("Duration mismatch");
     }catch(err){errors.push({id:t.id,error:err.message});}
   }
   console.log(JSON.stringify({stats:store.stats(),errors},null,2));process.exitCode=errors.length?1:0;
 }
}catch(err){console.error(err.message);process.exitCode=1;}
