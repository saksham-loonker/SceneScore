import {randomBytes,randomUUID} from "crypto";
import {createSessionState,type SessionState,type SessionMode,type TranscriptSegment} from "@scenescore/shared";
export interface RuntimeSession {
 state:SessionState; capability:string; heartbeat:number; controller:AbortController;
 sttBusy:boolean; moodBusy:boolean; lastMoodRequest:number; backoffUntil:number; failures:number;
 segmentIds:Set<string>; lastSegmentEnd:number;
 lastAcknowledgement?:{id:string;trackId:string;success:boolean;playbackRevision:number;controlRevision:number};
}
export class SessionStore {
 private sessions=new Map<string,RuntimeSession>();
 constructor(private clock:()=>number=()=>performance.now(),private onClose:(s:RuntimeSession)=>void|Promise<void>=()=>{}){}
 create(mode:SessionMode){
   if(this.sessions.size>=8||mode==="live"&&[...this.sessions.values()].some(s=>s.state.mode==="live"))throw new Error("Only one Live session may run at a time");
   const id=randomUUID(),state=createSessionState(id,mode,this.clock());
   const entry:RuntimeSession={state,capability:randomBytes(32).toString("hex"),heartbeat:this.clock(),controller:new AbortController(),
     sttBusy:false,moodBusy:false,lastMoodRequest:-Infinity,backoffUntil:0,failures:0,segmentIds:new Set(),lastSegmentEnd:-1};
   this.sessions.set(id,entry);return entry;
 }
 get(id:string){return this.sessions.get(id);}
 authenticate(id:string,capability:string){const s=this.sessions.get(id);return s&&s.capability===capability?s:undefined;}
 touch(id:string){const s=this.get(id);if(s)s.heartbeat=this.clock();}
 close(id:string){
   const s=this.sessions.get(id);if(!s)return;
   s.state.stopped=true;s.state.status="closed";s.controller.abort();
   s.state.transcriptWindow=[];s.state.decisions=[];s.state.pendingPlayback=null;s.state.pendingMood=null;s.state.confirmationCount=0;s.segmentIds.clear();
   this.sessions.delete(id);return this.onClose(s);
 }
 evictIdle(ttl:number){const ids:string[]=[];for(const [id,s]of this.sessions)if(this.clock()-s.heartbeat>ttl){ids.push(id);this.close(id);}return ids;}
 pruneTranscripts(windowMs:number,maxChars:number){for(const s of this.sessions.values())trimTranscript(s.state,this.clock(),windowMs,maxChars);}
 size(){return this.sessions.size;}
 async closeAll(){await Promise.all([...this.sessions.keys()].map(id=>this.close(id)));}
}
export function trimTranscript(s:SessionState,now:number,windowMs:number,maxChars:number) {
 s.transcriptWindow=s.transcriptWindow.filter(v=>now-v.endMs<=windowMs);
 let count=s.transcriptWindow.reduce((n,v)=>n+v.text.length,0);
 while(count>maxChars&&s.transcriptWindow.length>1)count-=s.transcriptWindow.shift()!.text.length;
 if(count>maxChars&&s.transcriptWindow[0])s.transcriptWindow[0].text=s.transcriptWindow[0].text.slice(-maxChars);
}
