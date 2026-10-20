import {SttAdapter,type SttResult,type SttStatus} from "./SttAdapter";
import {config,type ServerConfig} from "../config";
import {readJson,ProviderError,retryAfter} from "./http";
export class RemoteSttAdapter extends SttAdapter {
 private ready=false;private controller=new AbortController();
 constructor(private cfg:ServerConfig=config()) {super();}
 async start(){this.controller=new AbortController();this.ready=true;}
 async stop(){this.ready=false;this.controller.abort();}
 status():SttStatus{return {ready:this.ready,loading:false,error:null};}
 async transcribeAudio(audio:string,session:string,segment:string,lang?:string,signal?:AbortSignal):Promise<SttResult>{
   if(!this.ready)throw new Error("Remote transcription is not ready");
   const c=this.cfg,key=c.sttApiKey||(c.sttProvider==="openrouter"?c.openRouterApiKey:"");
   if(!key)throw new Error("Configure the selected transcription service key");
   const form=new FormData();form.append("file",new Blob([Buffer.from(audio,"base64")],{type:"audio/wav"}),"segment.wav");
   form.append("model",c.sttModel);if(lang)form.append("language",lang);
   const signals=[this.controller.signal,AbortSignal.timeout(c.sttTimeoutMs)];if(signal)signals.push(signal);
   const response=await fetch(c.sttBaseUrl.replace(/\/$/,"")+"/audio/transcriptions",{
     method:"POST",headers:{Authorization:"Bearer "+key},body:form,signal:AbortSignal.any(signals)});
   if(!response.ok)throw new ProviderError("Transcription service failed",retryAfter(response),response.status);
   const data=await readJson(response);if(typeof data.text!=="string"||data.text.length>8000)throw new ProviderError("Invalid transcription response");
   return {text:data.text,language:typeof data.language==="string"?data.language:lang};
 }
}
