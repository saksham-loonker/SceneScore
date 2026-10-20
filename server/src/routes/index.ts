import express from "express";
import fs from "fs";
import path from "path";
import {randomUUID} from "crypto";
import {z} from "zod";
import {MoodSchema,ALL_MOODS,buildBalancedShortlist,selectTrack,reduceDecision,clearStreak,makePlaybackCommand,acknowledgePlayback,
 type Mood,type Track,type SessionState} from "@scenescore/shared";
import {CatalogueStore} from "../catalogue/CatalogueStore";
import {inspectAudio,validateCaptureWav} from "../catalogue/audioMetadata";
import {SessionStore,trimTranscript,type RuntimeSession} from "../sessions/SessionStore";
import {SttAdapter} from "../services/SttAdapter";
import {callMoodModel} from "../services/OpenRouterMoodAdapter";
import {ProviderError} from "../services/http";
import {ROOT,type ServerConfig} from "../config";
export interface ApiDeps {cfg:ServerConfig;catalogue:CatalogueStore;sessions:SessionStore;stt:SttAdapter;clock:()=>number;mood:typeof callMoodModel;writeToken:string;}
const asyncRoute=(fn:(req:express.Request,res:express.Response)=>Promise<unknown>):express.RequestHandler=>(req,res,next)=>{void fn(req,res).catch(next);};
export function createApiRouter(d:ApiDeps) {
 const router=express.Router(),{cfg:c,catalogue:cat,sessions,stt,clock}=d;
 function auth(req:express.Request):RuntimeSession {
   const s=sessions.authenticate(String(req.params.id),req.header("x-scenescore-session")||"");
   if(!s)throw Object.assign(new Error("Invalid or closed session"),{httpStatus:403});return s;
 }
 const state=(s:RuntimeSession)=>({...s.state,transcriptWindow:undefined,transcriptCharacters:s.state.transcriptWindow.reduce((n,t)=>n+t.text.length,0)});
 const command=(s:RuntimeSession,t:Track,mood:Mood,intensity:number,reason:string)=>{
   const cmd=makePlaybackCommand(s.state,t,mood,intensity,clock(),reason,randomUUID());s.state.pendingPlayback=cmd;return cmd;
 };
 const write:express.RequestHandler=(req,res,next)=>req.header("x-scenescore-token")===d.writeToken?next():res.status(403).json({error:"Local write token required"});
 router.get("/config",(_req,res)=>res.json({
   sttProvider:c.sttProvider,sttModel:c.sttProvider==="local-whisper"?c.whisperModel:c.sttModel,stt:stt.status(),
   openRouterModel:c.openRouterModel,liveAvailable:!!c.openRouterApiKey,writeToken:d.writeToken,
   localAudio:c.sttProvider==="local-whisper",audioRecipient:c.sttProvider==="local-whisper"?"Local Whisper Tiny on this computer":new URL(c.sttBaseUrl).origin,
   transcriptRecipient:"OpenRouter and the configured model provider",freeModelWarning:c.openRouterModel.endsWith(":free"),
   privacyLinks:{mood:"https://openrouter.ai/privacy",model:"https://openrouter.ai/"+c.openRouterModel},
   timings:{moodIntervalMs:c.moodIntervalMs,crossfadeMs:c.crossfadeMs,minTrackDurationMs:c.minTrackDurationMs},defaultVolume:c.defaultVolume,
   catalogueCounts:cat.stats()}));
 router.get("/catalogue",(_req,res)=>res.json({tracks:cat.metadata(),stats:cat.stats(),version:cat.version}));
 const demoFiles=new Map(ALL_MOODS.map(m=>["demo-"+m,path.join(ROOT,"catalogue/demo-synthetic",m+"-pad.wav")]));
 router.get("/demo/catalogue",(_req,res)=>res.json({tracks:ALL_MOODS.filter(m=>fs.existsSync(demoFiles.get("demo-"+m)!)).map(m=>({
   id:"demo-"+m,title:m[0].toUpperCase()+m.slice(1)+" synthetic pad",creator:"SceneScore procedural demo",moods:[m],
   intensity:m==="triumphant"?0.75:m==="tense"?0.6:0.3,instrumental:true,enabled:true,synthetic:true,durationSeconds:10,
   audioUrl:"/api/demo/tracks/demo-"+m+"/audio"}))}));
 router.get("/demo/tracks/:id/audio",(req,res)=>{
   const p=demoFiles.get(String(req.params.id));if(!p||!fs.existsSync(p))return res.status(404).json({error:"Demo fixture unavailable"});
   return sendAudio(req,res,p,"audio/wav");
 });
 router.post("/sessions",asyncRoute(async(req,res)=>{
   const mode=z.enum(["live","demo"]).parse(req.body.mode);
   if(mode==="live"&&!c.openRouterApiKey)return res.status(409).json({error:"Add OPENROUTER_API_KEY to the root .env for Live mood analysis. Demo needs no key."});
   if(mode==="live"&&c.sttProvider==="compatible"&&!c.sttApiKey)return res.status(409).json({error:"Configure STT_API_KEY for the selected remote transcription service"});
   const entry=sessions.create(mode);entry.state.catalogueVersion=cat.version;
   if(mode==="live"){
     void stt.start().then(()=>{if(sessions.get(entry.state.generation)===entry)entry.state.status="ready";}).catch(()=>{});
   }else entry.state.status="ready";
   const neutral=selectTrack("neutral",0.3,cat.eligible(),null);
   const initial=neutral?command(entry,neutral,"neutral",0.3,"Initial neutral soundtrack"):null;
   res.json({sessionId:entry.state.generation,capability:entry.capability,status:entry.state.status,command:initial,state:state(entry)});
 }));
 router.get("/sessions/:id/status",(req,res)=>{const s=auth(req);res.json({state:state(s),status:s.state.status,stt:stt.status()});});
 router.post("/sessions/:id/heartbeat",(req,res)=>{auth(req);sessions.touch(String(req.params.id));res.json({alive:true});});
 router.post("/sessions/:id/audio",asyncRoute(async(req,res)=>{
   const s=auth(req),id=String(req.params.id),input=z.object({
     audio:z.string().max(1400000).regex(/^[A-Za-z0-9+/]*={0,2}$/),segmentId:z.string().regex(/^seg-[0-9]+$/),
     startMs:z.number().finite().nonnegative(),endMs:z.number().finite().positive(),
   }).strict().parse(req.body);
   if(s.state.mode!=="live"||!stt.status().ready) return res.status(409).json({error:"Live transcription is not ready"});
   if(s.sttBusy)return res.status(429).json({error:"Transcription busy; drop stale queued audio"});
   if(s.segmentIds.has(input.segmentId)||input.startMs<s.lastSegmentEnd||input.endMs<=input.startMs)
     return res.status(409).json({error:"Duplicate or out-of-order segment"});
   const bytes=Buffer.from(input.audio,"base64");validateCaptureWav(bytes);
   s.segmentIds.add(input.segmentId);if(s.segmentIds.size>512)s.segmentIds.delete(s.segmentIds.values().next().value!);
   s.lastSegmentEnd=input.endMs;s.sttBusy=true;s.state.status="running";
   try {
     const result=await stt.transcribeAudio(input.audio,id,input.segmentId,c.sttLanguage||undefined,s.controller.signal);
     if(sessions.get(id)!==s||s.controller.signal.aborted)return res.status(410).json({error:"Session closed"});
     const text=result.text.trim().slice(0,c.transcriptMaxChars),now=clock();
     if(text){s.state.transcriptRevision++;s.state.transcriptWindow.push({revision:s.state.transcriptRevision,text,startMs:now,endMs:now});}
     trimTranscript(s.state,now,c.transcriptWindowMs,c.transcriptMaxChars);
     res.json({accepted:!!text,revision:s.state.transcriptRevision});
   }catch{
     if(sessions.get(id)!==s)return res.status(410).json({error:"Session closed"});
     Object.assign(s.state,clearStreak);
     return res.status(502).json({error:"Transcription unavailable; keeping current track. Check setup or restart Live."});
   }
   finally{s.sttBusy=false;}
 }));
 router.post("/sessions/:id/decide",asyncRoute(async(req,res)=>{
   const s=auth(req),id=String(req.params.id),now=clock();trimTranscript(s.state,now,c.transcriptWindowMs,c.transcriptMaxChars);
   if(s.state.pendingPlayback&&now-s.state.pendingPlayback.createdAt>c.recommendationMaxAgeMs){s.state.pendingPlayback=null;Object.assign(s.state,clearStreak);}
   const hold=(reason:string)=>res.json({reason,state:state(s),command:null});
   if(s.state.mode!=="live")return hold("Demo has no provider calls");
   if(s.state.manualMood!=="auto")return hold("Manual override active");
   if(s.moodBusy||s.state.pendingPlayback||now<s.state.transitionUntil)return hold("A request or transition is in progress");
   if(now-s.lastMoodRequest<c.moodIntervalMs||now<s.backoffUntil)return hold("Waiting for analysis interval");
   if(!s.state.transcriptWindow.length||s.state.transcriptRevision<=s.state.lastSubmittedRevision)return hold("No new speech");
   const revision=s.state.transcriptRevision,control=s.state.controlRevision,playback=s.state.playbackRevision,version=cat.version;
   const tracks=cat.eligible(),offered=buildBalancedShortlist(tracks,s.state.currentTrackId);
   s.moodBusy=true;s.lastMoodRequest=now;s.state.lastSubmittedRevision=revision;
   const requestController=new AbortController();(s as RuntimeSession&{moodController?:AbortController}).moodController=requestController;
   try{
     const rec=await d.mood({recentTranscript:s.state.transcriptWindow.map(t=>t.text).join(" ").slice(-c.transcriptMaxChars),transcriptRevision:revision,
       currentMood:s.state.currentMood,currentIntensity:s.state.currentIntensity,currentTrackId:s.state.currentTrackId,
       trackElapsedMs:clock()-s.state.trackStartMs,previousDecisions:s.state.decisions.slice(-5),shortList:offered,catalogueVersion:version},
       tracks,AbortSignal.any([s.controller.signal,requestController.signal]),c);
     if(sessions.get(id)!==s||s.state.controlRevision!==control||s.state.playbackRevision!==playback||cat.version!==version||
       requestController.signal.aborted)return res.status(409).json({error:"Stale decision discarded"});
     const result=reduceDecision({state:s.state,recommendation:rec,nowMs:clock(),catalogTracks:cat.eligible(),
       shortList:offered.map(t=>t.id),config:c,observationRevision:revision,requestedAt:now});
     Object.assign(s.state,result.newState);s.failures=0;
     const cmd=result.trackIdToPlay?command(s,tracks.find(t=>t.id===result.trackIdToPlay)!,rec.mood,rec.intensity,result.reason):null;
     const decision={timeMs:Date.now(),proposedMood:rec.mood,confidence:rec.confidence,explanation:rec.explanation,
       applied:false,held:result.held,rejected:result.rejected,reason:result.reason};
     s.state.decisions=[...s.state.decisions,decision].slice(-10);
     res.json({command:cmd,state:state(s),reason:result.reason});
   }catch(err){
     if(sessions.get(id)===s&&!requestController.signal.aborted){
       Object.assign(s.state,clearStreak);s.failures++;
       s.backoffUntil=clock()+Math.max(Math.min(60000,15000*2**(s.failures-1)),err instanceof ProviderError?err.retryAfterMs:0);
       s.state.decisions=[...s.state.decisions,{timeMs:Date.now(),proposedMood:s.state.currentMood,confidence:0,
         explanation:"Mood analysis unavailable",applied:false,held:true,rejected:true,reason:"Keeping the current soundtrack"}].slice(-10);
     }
     if(sessions.get(id)!==s)return res.status(410).json({error:"Session closed"});
     res.json({command:null,state:state(s),reason:"Mood analysis failed; keeping current track",retryAfterMs:Math.max(0,s.backoffUntil-clock())});
   }finally{s.moodBusy=false;}
 }));
 router.post("/sessions/:id/control",(req,res)=>{
   const s=auth(req),input=z.object({action:z.enum(["manual","auto","next","invalidate","initial","retry"]),mood:MoodSchema.optional()}).strict().parse(req.body);
   (s as RuntimeSession&{moodController?:AbortController}).moodController?.abort();
   s.state.controlRevision++;s.state.pendingPlayback=null;Object.assign(s.state,clearStreak);
   if(input.action==="auto"){s.state.manualMood="auto";s.state.lastSubmittedRevision=s.state.transcriptRevision;return res.json({state:state(s),command:null});}
   if(input.action==="invalidate")return res.json({state:state(s),command:null});
   const mood=input.action==="manual"||input.action==="retry"?MoodSchema.parse(input.mood):input.action==="initial"?"neutral":s.state.currentMood;
   if(input.action==="manual")s.state.manualMood=mood;
   const t=selectTrack(mood,s.state.currentIntensity,cat.eligible(),input.action==="next"?s.state.currentTrackId:null,
     s.state.recentTrackIds,input.action==="next");
   const cmd=t?command(s,t,mood,s.state.currentIntensity,"Manual soundtrack choice"):null;
   res.json({state:state(s),command:cmd,reason:cmd?"Ready for playback":"No eligible alternative for that mood; keeping current track"});
 });
 router.post("/sessions/:id/playback",(req,res)=>{
   const s=auth(req),input=z.object({id:z.string().uuid(),trackId:z.string(),success:z.boolean()}).strict().parse(req.body);
   const previous=s.lastAcknowledgement;
   if(previous&&previous.id===input.id&&previous.trackId===input.trackId&&previous.success===input.success&&
      previous.playbackRevision===s.state.playbackRevision&&previous.controlRevision===s.state.controlRevision)
     return res.json({state:state(s)});
   const cmd=s.state.pendingPlayback;
   if(!cmd||clock()-cmd.createdAt>c.recommendationMaxAgeMs||!cat.eligible().some(t=>t.id===input.trackId&&cat.isEligible(t)))
     return res.status(409).json({error:"Playback command expired or track became unavailable"});
   Object.assign(s.state,acknowledgePlayback(s.state,input.id,input.trackId,input.success,clock(),c));
   s.lastAcknowledgement={...input,playbackRevision:s.state.playbackRevision,controlRevision:s.state.controlRevision};
   if(input.success){
     const last=s.state.decisions.at(-1);if(last&&last.held){last.applied=true;last.held=false;last.reason="Playback started";}
   }
   res.json({state:state(s)});
 });
 router.post("/sessions/:id/stop",asyncRoute(async(req,res)=>{
   const id=String(req.params.id);if(!sessions.get(id))return res.json({stopped:true});auth(req);await sessions.close(id);
   res.json({stopped:true});
 }));
 router.post("/catalogue/import",write,express.raw({type:"multipart/form-data",limit:"40mb"}),asyncRoute(async(req,res)=>{
   if(!Buffer.isBuffer(req.body))return res.status(400).json({error:"Upload multipart audio files and manifest"});
   const contentType=req.header("content-type")||"";
   const data=await new Request("http://localhost/import",{method:"POST",headers:{"Content-Type":contentType},body:new Uint8Array(req.body)}).formData();
   const manifest=data.get("manifest");if(!manifest||typeof manifest==="string"&&manifest.length>1024*1024)throw new Error("Missing or oversized manifest");
   const raw=typeof manifest==="string"?manifest:await manifest.text();if(Buffer.byteLength(raw)>1024*1024)throw new Error("Manifest too large");
   const assets=new Map<string,Buffer>();
   for(const value of data.getAll("audio"))if(typeof value!=="string"){
     if(assets.has(value.name))throw new Error("Duplicate uploaded filename");
     assets.set(value.name,Buffer.from(await value.arrayBuffer()));
   }
   const imported=cat.import(JSON.parse(raw),assets);
   res.json({imported:imported.length,tracks:cat.metadata(),stats:cat.stats(),message:"Imported as pending. Review recording rights and instrumental content before approval. "+(cat.creditsWarning||"")});
 }));
 router.post("/catalogue/:id/review",write,(req,res)=>{
   const review=z.object({approved:z.boolean(),reviewedBy:z.string().trim().min(1).max(100),evidenceUrl:z.string().url(),
     licenceNotice:z.string().trim().min(1).max(4000),confirmedInstrumental:z.boolean()}).strict().parse(req.body);
   const track=cat.review(String(req.params.id),review);res.json({track,tracks:cat.metadata(),stats:cat.stats(),warning:cat.creditsWarning});
 });
 router.get("/tracks/:id/audio",(req,res)=>{
   const track=cat.eligible().find(t=>t.id===req.params.id);if(!track||!cat.isEligible(track))return res.status(404).json({error:"Track unavailable"});
   const file=cat.resolve(track),meta=inspectAudio(fs.readFileSync(file));return sendAudio(req,res,file,meta.mime);
 });
 return router;
}
export function sendAudio(req:express.Request,res:express.Response,file:string,mime:string){
 const size=fs.statSync(file).size,range=req.header("range");let start=0,end=size-1;
 if(range){
   const match=/^bytes=(\d*)-(\d*)$/.exec(range);
   if(!match||!match[1]&&!match[2])return res.status(416).set("Content-Range",`bytes */${size}`).end();
   if(!match[1]){const suffix=Number(match[2]);start=Math.max(0,size-suffix);if(suffix<=0)start=size;}
   else {start=Number(match[1]);if(match[2])end=Math.min(size-1,Number(match[2]));}
   if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>=size||end<start)
     return res.status(416).set("Content-Range",`bytes */${size}`).end();
   res.status(206).set("Content-Range",`bytes ${start}-${end}/${size}`);
 }
 res.set({"Content-Type":mime,"Accept-Ranges":"bytes","Content-Length":String(end-start+1),"Cache-Control":"no-store"});
 fs.createReadStream(file,{start,end}).on("error",()=>res.destroy()).pipe(res);return res;
}
