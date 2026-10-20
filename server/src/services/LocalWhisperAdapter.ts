import {spawn,type ChildProcess,type SpawnOptions} from "child_process";
import path from "path";
import {StringDecoder} from "string_decoder";
import {SttAdapter,type SttResult,type SttStatus} from "./SttAdapter";
import {config,ROOT,type ServerConfig} from "../config";
type Spawner=(file:string,args:string[],options:SpawnOptions)=>ChildProcess;
export class LocalWhisperAdapter extends SttAdapter {
 private proc:ChildProcess|null=null;
 private ready=false;private error:string|null=null;private starting:Promise<void>|null=null;
 private startup:{resolve:()=>void;reject:(e:Error)=>void;timer:ReturnType<typeof setTimeout>}|null=null;
 private pending:{id:string;resolve:(v:SttResult)=>void;reject:(e:Error)=>void;cleanup:()=>void}|null=null;
 constructor(private cfg:ServerConfig=config(),private spawnChild:Spawner=spawn){super();}
 status():SttStatus{return {ready:this.ready,loading:!!this.starting&&!this.error,error:this.error};}
 start():Promise<void>{
   if(this.ready)return Promise.resolve();if(this.starting)return this.starting;
   this.error=null;
   const c=this.cfg;
   const env:NodeJS.ProcessEnv={HF_HUB_OFFLINE:"1",HF_HUB_DISABLE_TELEMETRY:"1",PYTHONUNBUFFERED:"1",PYTHONIOENCODING:"utf-8"};
   for(const name of ["PATH","Path","SystemRoot","WINDIR","TEMP","TMP","LANG"])if(process.env[name])env[name]=process.env[name];
   let resolveStart!:()=>void,rejectStart!:(e:Error)=>void;
   const promise=new Promise<void>((resolve,reject)=>{resolveStart=resolve;rejectStart=reject;});
   this.starting=promise;
   this.startup={resolve:()=>{this.startup=null;this.starting=null;resolveStart();},reject:e=>{this.startup=null;this.starting=null;rejectStart(e);},
     timer:setTimeout(()=>this.fail("Local Whisper startup timed out",true),c.whisperStartupTimeoutMs)};
   try {
     const child=this.spawnChild(c.whisperPython,[path.join(ROOT,"tools/stt/worker.py"),"--model-dir",c.whisperModelDir,
       "--device",c.whisperDevice,"--compute-type",c.whisperComputeType,"--cpu-threads",String(c.whisperCpuThreads),"--model",c.whisperModel],
       {env,shell:false,windowsHide:true,stdio:["pipe","pipe","pipe"],cwd:ROOT});
     this.proc=child;let buffer="";const decoder=new StringDecoder("utf8");
     child.on("error",()=>{if(this.proc===child)this.fail("Cannot launch local Python. Check WHISPER_PYTHON and dependencies.",true);});
     child.on("exit",()=>{if(this.proc===child){this.proc=null;this.fail("Local Whisper worker exited",false);}});
     child.stdin?.on("error",()=>{if(this.proc===child)this.fail("Local Whisper input closed",true);});
     child.stderr?.on("data",()=>{}); // Drain diagnostics; never log audio/transcript or provider content.
     child.stdout?.on("data",(data:Buffer)=>{
       if(this.proc!==child)return;
       buffer+=decoder.write(data);
       if(Buffer.byteLength(buffer)>65536){this.fail("Worker protocol limit exceeded",true);return;}
       let split:number;
       while((split=buffer.indexOf("\n"))>=0){
         const line=buffer.slice(0,split);buffer=buffer.slice(split+1);
         try {
           const msg=JSON.parse(line);
           if(msg.type==="ready"){
             if(msg.ready!==true){this.fail("Local model could not load. Verify weights and Python dependencies.",true);return;}
             this.ready=true;if(this.startup){clearTimeout(this.startup.timer);this.startup.resolve();}
           }else if(msg.type==="result"&&this.pending?.id===msg.id){
             if(msg.error){this.fail("Local transcription failed",true);return;}
             if(typeof msg.text!=="string"||msg.text.length>8000){this.fail("Malformed worker result",true);return;}
             const pending=this.pending!;this.pending=null;pending.cleanup();pending.resolve({text:msg.text,language:msg.language,quality:msg.quality});
           }else {this.fail("Unexpected worker message",true);return;}
         }catch{this.fail("Malformed worker protocol",true);return;}
       }
     });
   }catch{this.fail("Cannot launch local Python",true);}
   return promise;
 }
 private fail(message:string,terminate:boolean){
   this.ready=false;this.error=message;
   if(this.startup){clearTimeout(this.startup.timer);this.startup.reject(new Error(message));}
   if(this.pending){const p=this.pending;this.pending=null;p.cleanup();p.reject(new Error(message));}
   if(terminate)void this.stop(true);
 }
 async stop(preserveError=false):Promise<void>{
   const child=this.proc;this.proc=null;this.ready=false;
   if(!preserveError)this.error=null;
   if(this.startup){clearTimeout(this.startup.timer);this.startup.reject(new Error("Local Whisper startup cancelled"));}
   if(this.pending){const p=this.pending;this.pending=null;p.cleanup();p.reject(new Error("Local transcription cancelled"));}
   if(!child)return;
   await new Promise<void>(resolve=>{
     let done=false;
     const finish=()=>{if(done)return;done=true;clearTimeout(force);clearTimeout(deadline);resolve();};
     const force=setTimeout(()=>{try{child.kill("SIGKILL");}catch{}},500);
     const deadline=setTimeout(finish,1500);
     child.once("exit",finish);child.once("error",finish);
     try {child.kill("SIGTERM");}catch{finish();}
   });
 }
 transcribeAudio(audio:string,session:string,segment:string,lang?:string,signal?:AbortSignal):Promise<SttResult>{
   if(!this.proc||!this.ready)return Promise.reject(new Error("Local Whisper is not ready"));
   if(this.pending)return Promise.reject(new Error("Local transcription is busy"));
   if(signal?.aborted)return Promise.reject(new Error("Session stopped"));
   const id=session+":"+segment;const child=this.proc;
   return new Promise((resolve,reject)=>{
     const abort=()=>this.fail("Local transcription cancelled",true);
     const timer=setTimeout(()=>this.fail("Local transcription timed out; restart Live",true),this.cfg.sttTimeoutMs);
     this.pending={id,resolve,reject,cleanup:()=>{clearTimeout(timer);signal?.removeEventListener("abort",abort);}};
     signal?.addEventListener("abort",abort,{once:true});
     const message=JSON.stringify({id,session,segment,audio,lang:lang||null})+"\n";
     if(Buffer.byteLength(message)>1450000){this.fail("Audio message exceeds limit",true);return;}
     child.stdin?.write(message,e=>{if(e&&this.proc===child)this.fail("Local transcription input failed",true);});
   });
 }
}
