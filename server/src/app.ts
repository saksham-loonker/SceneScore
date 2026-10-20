import express from "express";
import path from "path";
import fs from "fs";
import {randomBytes} from "crypto";
import {config,ROOT,type ServerConfig} from "./config";
import {CatalogueStore} from "./catalogue/CatalogueStore";
import {SessionStore} from "./sessions/SessionStore";
import {LocalWhisperAdapter} from "./services/LocalWhisperAdapter";
import {RemoteSttAdapter} from "./services/RemoteSttAdapter";
import {callMoodModel} from "./services/OpenRouterMoodAdapter";
import {createApiRouter,type ApiDeps} from "./routes";
export function createApp(overrides:Partial<ApiDeps>={}){
 const cfg=overrides.cfg??config(),clock=overrides.clock??(()=>performance.now());
 const stt=overrides.stt??(cfg.sttProvider==="local-whisper"?new LocalWhisperAdapter(cfg):new RemoteSttAdapter(cfg));
 const sessions=overrides.sessions??new SessionStore(clock,s=>{if(s.state.mode==="live")return stt.stop();});
 const deps:ApiDeps={cfg,clock,stt,sessions,catalogue:overrides.catalogue??new CatalogueStore(cfg.catalogueManifest,cfg.catalogueLicenceMode),
   mood:overrides.mood??callMoodModel,writeToken:randomBytes(32).toString("hex"),...overrides};
 const app=express();app.disable("x-powered-by");app.set("trust proxy",false);
 app.use((req,res,next)=>{
   let host:URL;try{host=new URL("http://"+req.headers.host);}catch{return res.status(403).json({error:"Invalid local host"});}
   if(!["127.0.0.1","localhost","[::1]"].includes(host.hostname)||Number(host.port||80)!==req.socket.localPort)
     return res.status(403).json({error:"Untrusted Host"});
   const origin=req.header("origin");
   const allowed=new Set([cfg.webOrigin,`http://localhost:${req.socket.localPort}`,`http://127.0.0.1:${req.socket.localPort}`,
     "http://localhost:5173","http://127.0.0.1:5173"]);
   if(origin&&!allowed.has(origin))return res.status(403).json({error:"Untrusted Origin"});
   res.set({"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"});
   if(origin){res.set("Access-Control-Allow-Origin",origin);res.vary("Origin");}
   if(req.method==="OPTIONS")return res.set({"Access-Control-Allow-Methods":"GET,POST,OPTIONS",
     "Access-Control-Allow-Headers":"Content-Type,X-SceneScore-Session,X-SceneScore-Token"}).status(204).end();
   next();
 });
 app.use(express.json({limit:"2mb",type:"application/json"}));
 app.get("/health",(_req,res)=>res.json({ok:true,sttProvider:cfg.sttProvider,stt:stt.status()}));
 app.use("/api",createApiRouter(deps));
 app.use("/api",(_req,res)=>res.status(404).json({error:"Unknown API endpoint"}));
 const dist=path.join(ROOT,"apps/web/dist");
 app.use(express.static(dist));
 app.get("*",(_req,res)=>fs.existsSync(path.join(dist,"index.html"))?res.sendFile(path.join(dist,"index.html")):
   res.status(503).json({error:"Build the frontend with npm run build"}));
 app.use((err:any,_req:express.Request,res:express.Response,_next:express.NextFunction)=>{
   if(res.headersSent)return res.end();
   const status=err.httpStatus??(err.type==="entity.too.large"?413:err.name==="ZodError"||err instanceof SyntaxError?400:400);
   res.status(status).json({error:err.name==="ZodError"?"Invalid request or manifest fields":String(err.message||"Request failed").slice(0,200)});
 });
 const timer=setInterval(()=>{sessions.evictIdle(cfg.sessionIdleTtlMs);sessions.pruneTranscripts(cfg.transcriptWindowMs,cfg.transcriptMaxChars);},1000);timer.unref();
 const dispose=async()=>{clearInterval(timer);await sessions.closeAll();await stt.stop();};
 return {app,deps,dispose};
}
