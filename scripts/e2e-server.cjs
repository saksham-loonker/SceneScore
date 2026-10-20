const fs=require("fs"),path=require("path");
const {config}=require("../server/dist/config"),{createApp}=require("../server/dist/app");
const base=path.resolve(__dirname,"../.test-artifacts");fs.mkdirSync(base,{recursive:true});
const directory=fs.mkdtempSync(path.join(base,"e2e-catalogue-"));
const cfg={...config(),port:13101,catalogueManifest:path.join(directory,"manifest.json")};
const runtime=createApp({cfg});const server=runtime.app.listen(cfg.port,cfg.host,()=>console.log("Isolated E2E server ready"));
async function stop(){
 await runtime.dispose();server.close(()=>{
   const absolute=path.resolve(directory);if(!absolute.startsWith(base+path.sep))throw new Error("Unsafe E2E cleanup");
   fs.rmSync(absolute,{recursive:true,force:true});
 });
}
process.once("SIGTERM",()=>void stop());process.once("SIGINT",()=>void stop());
