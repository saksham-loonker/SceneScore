import {createSessionState,DEFAULT_APP_CONFIG,reduceDecision,clearStreak,selectTrack,makePlaybackCommand,acknowledgePlayback,
 type SessionState,type Mood,type PlaybackTrack,type PlaybackCommand,type Track} from "@scenescore/shared";
import {PlaybackEngine} from "./audio/PlaybackEngine";
import {CaptureEngine,type CaptureSegment} from "./audio/CaptureEngine";
export interface ClientConfig {
 sttProvider:string;sttModel:string;liveAvailable:boolean;writeToken:string;openRouterModel:string;
 localAudio:boolean;audioRecipient:string;transcriptRecipient:string;freeModelWarning:boolean;
 privacyLinks:{mood:string;model:string};timings:{moodIntervalMs:number;crossfadeMs:number;minTrackDurationMs:number};defaultVolume:number;
}
export interface ViewState {
 mode:"demo"|"live";status:"idle"|"starting"|"running"|"stopped";microphone:string;transcription:string;
 error:string|null;notice:string;volume:number;muted:boolean;syntheticEnabled:boolean;
 config:ClientConfig|null;tracks:(Track&{eligible:boolean})[];demoTracks:PlaybackTrack[];runtime:SessionState;
 loadingTrack:PlaybackTrack|null;outgoingTrack:PlaybackTrack|null;fading:boolean;lag:boolean;
}
const observations:[number,Mood,number,string][]=[
 [15000,"warm",0.88,"Friendly plans"],[30000,"warm",0.91,"Appreciative conversation"],
 [45000,"warm",0.90,"Continued friendly tone"],[60000,"warm",0.45,"Unclear remark"],
 [75000,"playful",0.87,"Humorous story"],[90000,"playful",0.92,"Shared joking continues"],
 [105000,"playful",0,"Simulated API failure"]];
function aborted(){return new DOMException("Session stopped","AbortError");}
function delay(ms:number,signal:AbortSignal){return new Promise<void>((resolve,reject)=>{
 if(signal.aborted)return reject(aborted());
 const timer=setTimeout(()=>{signal.removeEventListener("abort",stop);resolve();},ms);
 const stop=()=>{clearTimeout(timer);reject(aborted());};signal.addEventListener("abort",stop,{once:true});
});}
export class SceneController {
 private view:ViewState={mode:"demo",status:"idle",microphone:"off",transcription:"Demo: simulated",error:null,
 notice:"Choose Demo or Live, then press Start.",volume:0.08,muted:false,syntheticEnabled:false,config:null,tracks:[],demoTracks:[],
 runtime:createSessionState("idle","demo",0),loadingTrack:null,outgoingTrack:null,fading:false,lag:false};
 private listeners=new Set<()=>void>();
 private epoch=0;private controlEpoch=0;private abort=new AbortController();
 private backend:{id:string;capability:string}|null=null;
 private engine:PlaybackEngine|null=null;private capture:CaptureEngine|null=null;
 private timers:ReturnType<typeof setTimeout>[]=[];private intervals:ReturnType<typeof setInterval>[]=[];
 private uploadBusy=false;private queued:CaptureSegment|null=null;private deciding=false;
 private transition:Promise<void>=Promise.resolve();
 private failedPlayback:PlaybackCommand|null=null;
 subscribe=(callback:()=>void)=>{this.listeners.add(callback);return ()=>{this.listeners.delete(callback);};};
 snapshot=()=>this.view;
 private publish(patch:Partial<ViewState>={}){
   this.view={...this.view,...patch,runtime:{...(patch.runtime??this.view.runtime)}};for(const fn of this.listeners)fn();
 }
 private isActive(epoch:number){return this.epoch===epoch&&!this.abort.signal.aborted;}
 private async json(url:string,options:RequestInit={},signal?:AbortSignal){
   const response=await fetch(url,{...options,signal:signal?AbortSignal.any([signal,AbortSignal.timeout(15000)]):AbortSignal.timeout(15000)});
   const data=await response.json();if(!response.ok)throw Object.assign(new Error(data.error||"Local service request failed"),{status:response.status});return data;
 }
 async init(){
   try {
     const [config,catalogue,demo]=await Promise.all([this.json("/api/config"),this.json("/api/catalogue"),this.json("/api/demo/catalogue")]);
     this.publish({config,tracks:catalogue.tracks,demoTracks:demo.tracks});
   }catch(err){this.publish({error:"Cannot reach the local backend. Start SceneScore with npm run dev or npm start."});}
 }
 private sessionRequest(path:string,body?:unknown,signal=this.abort.signal){
   const s=this.backend;if(!s)throw new Error("No Live session");
   return this.json("/api/sessions/"+s.id+"/"+path,{method:body===undefined?"GET":"POST",
     headers:{"Content-Type":"application/json","X-SceneScore-Session":s.capability},body:body===undefined?undefined:JSON.stringify(body)},signal);
 }
 private closeBackend(session:{id:string;capability:string}){
   void fetch("/api/sessions/"+session.id+"/stop",{method:"POST",headers:{"X-SceneScore-Session":session.capability},
     keepalive:true,signal:AbortSignal.timeout(10000)}).catch(()=>{});
 }
 private available():PlaybackTrack[]{return this.view.mode==="demo"&&this.view.syntheticEnabled?this.view.demoTracks:this.view.tracks.filter(t=>t.eligible);}
 private find(id:string|null){return this.available().find(t=>t.id===id)??null;}
 async start(){
   if(this.view.status==="starting"||this.view.status==="running")return;
   this.stop(false);const epoch=++this.epoch;this.abort=new AbortController();this.controlEpoch=0;
   const runtime=createSessionState(crypto.randomUUID(),this.view.mode,performance.now());
   this.publish({status:"starting",error:null,microphone:"off",transcription:this.view.mode==="demo"?"Demo: simulated":"Checking setup",
     runtime,notice:"Starting?"});
   try{
     const context=new AudioContext();this.engine=new PlaybackEngine(context);this.engine.setVolume(this.view.volume);this.engine.setMute(this.view.muted);
     await context.resume();if(!this.isActive(epoch))return;
     if(!this.view.config)await this.init();if(!this.isActive(epoch))return;
     if(!this.view.config)throw new Error("Local service unavailable");
     if(this.view.mode==="live"){
       if(!this.view.config.liveAvailable)throw new Error("Add OPENROUTER_API_KEY to the root .env and restart the backend. Demo needs no key.");
       const data=await this.json("/api/sessions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({mode:"live"})});
       const session={id:data.sessionId,capability:data.capability};
       if(!this.isActive(epoch)){this.closeBackend(session);return;}
       this.backend=session;this.view.runtime=data.state;
       this.intervals.push(setInterval(()=>{if(this.isActive(epoch))void this.sessionRequest("heartbeat",{}).catch(error=>{
         if(this.isActive(epoch)&&[403,410].includes(error.status)){this.stop();this.publish({error:"The Live session ended. Press Start to begin a new one."});}
       });},10000));
       const deadline=performance.now()+65000;
       while(this.isActive(epoch)){
         const status=await this.sessionRequest("status");
         if(!this.isActive(epoch))return;
         if(status.stt.error)throw new Error(status.stt.error);
         if(status.stt.ready)break;
         if(performance.now()>deadline)throw new Error("Local transcription startup timed out; verify model setup");
         this.publish({transcription:"Loading transcription model"});await delay(400,this.abort.signal);
       }
       if(!this.isActive(epoch))return;
       this.publish({microphone:"requesting",transcription:"Ready"});
       this.capture=new CaptureEngine(context,s=>this.upload(s,epoch),()=>{this.stop();this.publish({error:"Microphone or capture worker disconnected"});});
       const started=await this.capture.start();
       if(!started||!this.isActive(epoch))return;
       this.publish({microphone:"listening",transcription:"Listening for speech"});
       const initial=await this.sessionRequest("control",{action:"initial"});
       if(!this.isActive(epoch))return;
       this.publish({runtime:initial.state});
       if(initial.command)await this.execute(initial.command,epoch);
       this.intervals.push(setInterval(()=>void this.decide(epoch),this.view.config.timings.moodIntervalMs));
     }else{
       this.view.runtime.status="running";
       const t=selectTrack("neutral",0.3,this.available(),null);
       if(t){
         const cmd=makePlaybackCommand(this.view.runtime,t,"neutral",0.3,performance.now(),"Initial neutral soundtrack",crypto.randomUUID());
         this.view.runtime.pendingPlayback=cmd;await this.execute(cmd,epoch);
       }
       if(!this.isActive(epoch))return;
       for(const [at,mood,confidence,explanation]of observations){
         this.timers.push(setTimeout(()=>void this.demoObservation(mood,confidence,explanation,epoch),at));
       }
     }
     if(!this.isActive(epoch))return;
     this.publish({status:"running",notice:this.available().length?"Soundtrack active. Use headphones.":"No eligible music available. Import music or enable synthetic audio in Demo."});
   }catch(err){
     if(!this.isActive(epoch))return;
     const message=err instanceof Error?err.message:"Could not start";
     this.stop();this.publish({error:message,microphone:"off",transcription:"Error"});
   }
 }
 stop(clear=true){
   this.epoch++;this.controlEpoch++;this.abort.abort();
   this.capture?.stop();this.capture=null;
   const engine=this.engine;this.engine=null;
   engine?.stop();if(engine)void engine.context.close().catch(()=>{});
   for(const timer of this.timers)clearTimeout(timer);this.timers=[];
   for(const interval of this.intervals)clearInterval(interval);this.intervals=[];
   const backend=this.backend;this.backend=null;if(backend)this.closeBackend(backend);
   this.queued=null;this.uploadBusy=false;this.deciding=false;this.transition=Promise.resolve();this.failedPlayback=null;
   const runtime=createSessionState("stopped",this.view.mode,performance.now());runtime.stopped=true;runtime.status="closed";
   this.publish({status:"stopped",microphone:"off",transcription:this.view.mode==="demo"?"Demo: simulated":"Off",runtime,
     loadingTrack:null,outgoingTrack:null,fading:false,lag:false,...(clear?{error:null,notice:"Stopped. Capture and music are off."}:{})});
 }
 selectMode(mode:"demo"|"live"){this.stop();this.publish({mode,status:"idle",transcription:mode==="demo"?"Demo: simulated":"Not started"});}
 enableSynthetic(enabled:boolean){if(this.view.status!=="running"&&this.view.status!=="starting")this.publish({syntheticEnabled:enabled});}
 setVolume(volume:number){this.engine?.setVolume(volume);this.publish({volume});}
 toggleMute(){const muted=!this.view.muted;this.engine?.setMute(muted);this.publish({muted});}
 async resume(){
   const epoch=this.epoch;
   try{
     await this.engine?.resume();if(!this.isActive(epoch))return;
     const failed=this.failedPlayback;this.publish({error:null});
     if(failed&&this.view.status==="running"){
       await this.transition;if(!this.isActive(epoch))return;
       if(this.backend){
         const data=await this.sessionRequest("control",{action:"retry",mood:failed.mood});
         if(!this.isActive(epoch))return;this.publish({runtime:data.state});if(data.command)await this.execute(data.command,epoch);
       }else{
         const track=this.find(failed.trackId);if(!track)return;
         const cmd=makePlaybackCommand(this.view.runtime,track,failed.mood,failed.intensity,performance.now(),"Retry audio",crypto.randomUUID());
         this.view.runtime.pendingPlayback=cmd;await this.execute(cmd,epoch);
       }
     }
   }catch{if(this.isActive(epoch))this.publish({error:"Audio could not resume"});}
 }
 private upload(segment:CaptureSegment,epoch:number){
   if(!this.isActive(epoch))return;
   if(this.uploadBusy){this.queued=segment;this.publish({lag:true});return;}
   this.uploadBusy=true;this.publish({transcription:this.view.config?.localAudio?"Transcribing locally":"Transcribing with the configured remote service"});
   void this.sessionRequest("audio",segment).then(data=>{
     if(this.isActive(epoch)){
       this.view.runtime.transcriptRevision=data.revision;this.publish({transcription:"Listening for speech",lag:false});
     }
   }).catch(err=>{if(this.isActive(epoch))this.publish({transcription:"Transcription error",error:err.message});})
   .finally(()=>{
     if(!this.isActive(epoch))return;this.uploadBusy=false;const next=this.queued;this.queued=null;
     if(next&&segment.endMs+10000>=next.startMs)this.upload(next,epoch);
   });
 }
 private async decide(epoch:number){
   const s=this.view.runtime;
   if(!this.isActive(epoch)||this.deciding||s.manualMood!=="auto"||s.pendingPlayback||
      s.transcriptRevision<=s.lastSubmittedRevision)return;
   this.deciding=true;const control=this.controlEpoch;
   try{
     const data=await this.sessionRequest("decide",{});
     if(!this.isActive(epoch)||control!==this.controlEpoch)return;
     this.publish({runtime:{...data.state,transcriptRevision:Math.max(data.state.transcriptRevision,this.view.runtime.transcriptRevision)},notice:data.reason});
     if(data.command)await this.execute(data.command,epoch);
   }catch(err){if(this.isActive(epoch)&&control===this.controlEpoch)this.publish({notice:"Analysis unavailable; keeping current track"});}
   finally{if(this.isActive(epoch))this.deciding=false;}
 }
 private async demoObservation(mood:Mood,confidence:number,explanation:string,epoch:number){
   if(!this.isActive(epoch)||this.view.runtime.manualMood!=="auto")return;
   const s=this.view.runtime,now=performance.now();
   const revision=++s.transcriptRevision;
   const result=reduceDecision({state:s,recommendation:{mood,intensity:mood==="playful"?0.48:0.28,confidence,explanation,trackId:null},
     nowMs:now,catalogTracks:this.available(),shortList:this.available().map(t=>t.id),observationRevision:revision,requestedAt:now});
   Object.assign(s,result.newState);
   s.decisions=[...s.decisions,{timeMs:Date.now(),proposedMood:mood,confidence,explanation,applied:false,
     held:result.held,rejected:result.rejected,reason:result.reason}].slice(-10);
   this.publish({runtime:s,notice:result.reason});
   if(result.trackIdToPlay){
     const track=this.find(result.trackIdToPlay)!;
     const cmd=makePlaybackCommand(this.view.runtime,track,mood,0.3,now,result.reason,crypto.randomUUID());this.view.runtime.pendingPlayback=cmd;
     await this.execute(cmd,epoch);
   }
 }
 private execute(cmd:PlaybackCommand,epoch:number):Promise<void>{
   const job=(async()=>{
     const engine=this.engine,track=this.find(cmd.trackId);if(!engine||!track||!this.isActive(epoch))return;
     const old=this.find(this.view.runtime.currentTrackId);this.publish({loadingTrack:track});
     try{
       const result=await engine.play("synthetic" in track?track.audioUrl:"/api/tracks/"+encodeURIComponent(track.id)+"/audio");
       if(!this.isActive(epoch))return;
       if(this.backend){
         let ack;
         try{ack=await this.sessionRequest("playback",{id:cmd.id,trackId:cmd.trackId,success:true});}
         catch(error){
           if(!this.isActive(epoch)||(error as Error&{status?:number}).status)throw error;
           ack=await this.sessionRequest("playback",{id:cmd.id,trackId:cmd.trackId,success:true});
         }
         if(!this.isActive(epoch))return;this.view.runtime=ack.state;
       }else{
         Object.assign(this.view.runtime,acknowledgePlayback(this.view.runtime,cmd.id,cmd.trackId,true,result.startedAtMs));
         const last=this.view.runtime.decisions.at(-1);if(last&&last.held){last.applied=true;last.held=false;last.reason="Playback started";}
       }
       this.publish({loadingTrack:null,outgoingTrack:old,fading:!!old,runtime:this.view.runtime,notice:cmd.reason});
       this.failedPlayback=null;
       await result.finished;
       if(this.isActive(epoch))this.publish({outgoingTrack:null,fading:false});
     }catch(err){
       if(!this.isActive(epoch))return;
       this.failedPlayback=cmd;
       if(this.backend){try{const data=await this.sessionRequest("playback",{id:cmd.id,trackId:cmd.trackId,success:false});
         if(this.isActive(epoch))this.view.runtime=data.state;}catch{}}
       else {this.view.runtime.pendingPlayback=null;Object.assign(this.view.runtime,clearStreak);}
       this.publish({loadingTrack:null,outgoingTrack:null,fading:false,error:(err as Error).message,notice:"Incoming playback failed; keeping current track"});
     }
   })();this.transition=job;return job;
 }
 control(action:"manual"|"auto"|"next",mood?:Mood){
   if(this.view.status!=="running")return;
   const epoch=this.epoch,control=++this.controlEpoch;
   this.publish({notice:this.view.fading?"Manual choice queued until the current fade ends":"Applying manual choice"});
   void (async()=>{
     await this.transition;
     if(!this.isActive(epoch)||control!==this.controlEpoch)return;
     if(this.backend){
       const data=await this.sessionRequest("control",{action,...(mood?{mood}:{})});
       if(!this.isActive(epoch)||control!==this.controlEpoch)return;
       this.publish({runtime:data.state,notice:data.reason||"Automatic analysis resumed; waiting for fresh speech"});
       if(data.command)await this.execute(data.command,epoch);
     }else{
       const s=this.view.runtime;s.controlRevision++;s.pendingPlayback=null;Object.assign(s,clearStreak);
       if(action==="auto"){s.manualMood="auto";s.lastObservationRevision=s.transcriptRevision;this.publish({runtime:s,notice:"Auto resumed; waiting for fresh observations"});return;}
       const target=action==="manual"?mood!:s.currentMood;if(action==="manual")s.manualMood=target;
       const t=selectTrack(target,s.currentIntensity,this.available(),action==="next"?s.currentTrackId:null,s.recentTrackIds,action==="next");
       if(!t){this.publish({runtime:s,notice:"No eligible alternative for that mood; keeping current track"});return;}
       const cmd=makePlaybackCommand(s,t,target,s.currentIntensity,performance.now(),"Manual soundtrack choice",crypto.randomUUID());
       s.pendingPlayback=cmd;await this.execute(cmd,epoch);
     }
   })().catch(err=>{if(this.isActive(epoch))this.publish({error:err.message});});
 }
}
