const {test}=require("node:test"),assert=require("node:assert/strict"),path=require("path");
const {once}=require("events");
const {createApp}=require("../server/dist/app"),{config}=require("../server/dist/config");
const {CatalogueStore}=require("../server/dist/catalogue/CatalogueStore");
const {temporary,install,wav,deferred,track}=require("./helpers.cjs");
async function fixture(t,options={}){
 const temp=temporary();const cat=new CatalogueStore(path.join(temp.dir,"manifest.json"));install(cat);
 let now=50000,calls=0,starts=0,stops=0;const stt={ready:false,status(){return {ready:this.ready,loading:false,error:null};},
 async start(){starts++;this.ready=true;},async stop(){stops++;this.ready=false;},
 async transcribeAudio(...args){return options.transcribe?options.transcribe(...args):{text:"some fresh fixture speech"};}};
 const mood=async(...args)=>{calls++;return options.mood?options.mood(...args):{mood:"warm",confidence:0.9,intensity:0.3,explanation:"Friendly",trackId:"t-warm"};};
 const c={...config(),openRouterApiKey:"test-key",sttApiKey:"test-stt-key",sttProvider:"compatible",catalogueManifest:cat.manifestPath,...options.config};
 const runtime=createApp({cfg:c,catalogue:cat,stt,clock:()=>now,mood});
 const server=runtime.app.listen(0,"127.0.0.1");await once(server,"listening");
 const base="http://127.0.0.1:"+server.address().port;
 t.after(async()=>{await runtime.dispose();server.closeIdleConnections();await new Promise(r=>server.close(r));temp.cleanup();});
 const request=async(url,body,cap,headers={})=>fetch(base+url,{method:body===undefined?"GET":"POST",
 headers:{"content-type":"application/json",...(cap?{"x-scenescore-session":cap}:{}),...headers},body:body===undefined?undefined:JSON.stringify(body)});
 async function session(){
  const r=await request("/api/sessions",{mode:"live"});assert.equal(r.status,200);const s=await r.json();
  if(s.command)await request("/api/sessions/"+s.sessionId+"/playback",{id:s.command.id,trackId:s.command.trackId,success:true},s.capability);
  return s;
 }
 async function audio(s,n){return request("/api/sessions/"+s.sessionId+"/audio",{audio:wav().toString("base64"),segmentId:"seg-"+n,startMs:(n-1)*1000,endMs:n*1000},s.capability);}
 return {runtime,base,request,session,audio,cat,stt,advance(ms){now+=ms;},get calls(){return calls;},get starts(){return starts;},get stops(){return stops;}};
}
test("local routes reject malicious Host/Origin, capabilities and unknown API paths",async t=>{
 const f=await fixture(t);
 assert.equal((await f.request("/api/config",undefined,undefined,{origin:"http://evil.invalid"})).status,403);
 const malicious=await new Promise((resolve,reject)=>{require("http").get(f.base+"/health",{headers:{Host:"evil.invalid"}},r=>{r.resume();resolve(r.statusCode);}).on("error",reject);});
 assert.equal(malicious,403);
 const s=await f.session();assert.notEqual(s.sessionId,s.capability);
 assert.equal((await f.request("/api/sessions/"+s.sessionId+"/status")).status,403);
 assert.equal((await f.request("/api/sessions/"+s.sessionId+"/control",{action:"next"},"bad")).status,403);
 assert.equal((await f.request("/api/missing")).status,404);
});
test("Demo needs no keys and never starts STT; Live setup fails before capture",async t=>{
 const f=await fixture(t,{config:{openRouterApiKey:""}});
 assert.equal((await f.request("/api/sessions",{mode:"live"})).status,409);
 assert.equal((await f.request("/api/sessions",{mode:"demo"})).status,200);assert.equal(f.starts,0);
 assert.equal((await f.request("/api/sessions",{mode:"invalid"})).status,400);
});
test("API integrates fresh speech, confirmations, dwell and successful playback acknowledgements",async t=>{
 const f=await fixture(t),s=await f.session(),base="/api/sessions/"+s.sessionId;
 const initial=await (await f.request(base+"/control",{action:"initial"},s.capability)).json();
 assert(initial.command);await f.request(base+"/playback",{id:initial.command.id,trackId:initial.command.trackId,success:true},s.capability);
 f.advance(15000);assert.equal((await f.audio(s,1)).status,200);
 const first=await (await f.request(base+"/decide",{},s.capability)).json();assert.equal(first.command,null);assert.equal(first.state.confirmationCount,1);
 f.advance(15000);await f.audio(s,2);
 const second=await (await f.request(base+"/decide",{},s.capability)).json();assert.equal(second.command,null);assert.equal(second.state.currentMood,"neutral");
 f.advance(15000);await f.audio(s,3);
 const third=await (await f.request(base+"/decide",{},s.capability)).json();assert.equal(third.command.trackId,"t-warm");assert.equal(third.state.currentMood,"neutral");
 const failed=await (await f.request(base+"/playback",{id:third.command.id,trackId:"t-warm",success:false},s.capability)).json();
 assert.equal(failed.state.currentMood,"neutral");assert.equal(failed.state.currentTrackId,"t-neutral");
 assert.equal((await f.request(base+"/playback",{id:third.command.id,trackId:"t-warm",success:true},s.capability)).status,409);
 const manual=await (await f.request(base+"/control",{action:"manual",mood:"warm"},s.capability)).json();
 const ack=await (await f.request(base+"/playback",{id:manual.command.id,trackId:"t-warm",success:true},s.capability)).json();
 assert.equal(ack.state.currentMood,"warm");assert.equal(f.calls,3);
});
test("marking revisions before await prevents concurrent requests counting twice",async t=>{
 const wait=deferred();const f=await fixture(t,{mood:()=>wait.promise}),s=await f.session(),base="/api/sessions/"+s.sessionId;
 await f.audio(s,1);const first=f.request(base+"/decide",{},s.capability);
 while(!f.calls)await new Promise(r=>setImmediate(r));
 const concurrent=await (await f.request(base+"/decide",{},s.capability)).json();assert.equal(concurrent.command,null);assert.equal(f.calls,1);
 wait.resolve({mood:"warm",confidence:0.9,intensity:0.3,explanation:"Friendly",trackId:"t-warm"});await first;
 f.advance(15000);await f.request(base+"/decide",{},s.capability);assert.equal(f.calls,1);
});
test("manual control invalidates a delayed model response and Auto clears old confirmations",async t=>{
 const wait=deferred(),f=await fixture(t,{mood:()=>wait.promise}),s=await f.session(),base="/api/sessions/"+s.sessionId;
 await f.audio(s,1);const model=f.request(base+"/decide",{},s.capability);while(!f.calls)await new Promise(r=>setImmediate(r));
 await f.request(base+"/control",{action:"manual",mood:"warm"},s.capability);
 wait.resolve({mood:"warm",confidence:0.9,intensity:0.3,explanation:"Friendly",trackId:"t-warm"});
 assert.equal((await model).status,409);
 const auto=await (await f.request(base+"/control",{action:"auto"},s.capability)).json();
 assert.equal(auto.state.pendingMood,null);assert.equal(auto.state.confirmationCount,0);assert.equal(auto.state.currentMood,"neutral");
});
test("Stop cancels and scrubs an in-flight transcription, and is idempotent",async t=>{
 const wait=deferred(),f=await fixture(t,{transcribe:()=>wait.promise}),s=await f.session(),base="/api/sessions/"+s.sessionId;
 const entry=f.runtime.deps.sessions.get(s.sessionId);const request=f.audio(s,1);
 while(!entry.sttBusy)await new Promise(r=>setImmediate(r));
 const stopped=await f.request(base+"/stop",{},s.capability);assert.equal(stopped.status,200);
 wait.resolve({text:"late private text"});assert.equal((await request).status,410);
 assert.equal(entry.state.transcriptWindow.length,0);assert(entry.controller.signal.aborted);assert.equal(f.runtime.deps.sessions.size(),0);
 assert.equal((await f.request(base+"/stop",{},s.capability)).status,200);
});
test("segments must be complete WAV, ordered and deduplicated",async t=>{
 const f=await fixture(t),s=await f.session(),base="/api/sessions/"+s.sessionId;
 const r=await f.request(base+"/audio",{audio:Buffer.from("not WAV").toString("base64"),segmentId:"seg-1",startMs:0,endMs:1000},s.capability);assert.equal(r.status,400);
 assert.equal((await f.audio(s,1)).status,200);assert.equal((await f.audio(s,1)).status,409);
});
test("provider failure clears a pending streak and never changes music",async t=>{
 let n=0;const f=await fixture(t,{mood:async()=>{if(++n===2)throw new Error("private upstream body");return {mood:"warm",confidence:0.9,intensity:0.3,explanation:"Friendly",trackId:"t-warm"};}});
 const s=await f.session(),base="/api/sessions/"+s.sessionId;await f.audio(s,1);await f.request(base+"/decide",{},s.capability);
 f.advance(15000);await f.audio(s,2);const result=await(await f.request(base+"/decide",{},s.capability)).json();
 assert.equal(result.state.confirmationCount,0);assert.equal(result.state.pendingMood,null);assert.equal(result.state.currentMood,"neutral");
 assert(!JSON.stringify(result).includes("private upstream body"));
});
test("asset routes enforce byte ranges, MIME type and local write tokens",async t=>{
 const f=await fixture(t);const normal=await f.request("/api/tracks/t-neutral/audio");assert.equal(normal.status,200);assert.equal(normal.headers.get("content-type"),"audio/wav");
 const partial=await f.request("/api/tracks/t-neutral/audio",undefined,undefined,{range:"bytes=0-9"});assert.equal(partial.status,206);assert.equal((await partial.arrayBuffer()).byteLength,10);
 for(const range of ["bytes=10-5","bytes=999999-","bytes=0-2,4-5","bytes=-0"])assert.equal((await f.request("/api/tracks/t-neutral/audio",undefined,undefined,{range})).status,416);
 const suffix=await f.request("/api/tracks/t-neutral/audio",undefined,undefined,{range:"bytes=-10"});assert.equal((await suffix.arrayBuffer()).byteLength,10);
 assert.equal((await f.request("/api/catalogue/t-neutral/review",{})).status,403);
});
test("multipart import stores files pending and reviewed approval persists",async t=>{
 const f=await fixture(t),token=(await(await f.request("/api/config")).json()).writeToken;
 const form=new FormData();form.append("manifest",JSON.stringify({schemaVersion:1,tracks:[track({id:"new",relativeAudioPath:"new.wav"})]}));
 form.append("audio",new Blob([wav(1,990)],{type:"audio/wav"}),"new.wav");
 const response=await fetch(f.base+"/api/catalogue/import",{method:"POST",headers:{"x-scenescore-token":token},body:form});
 assert.equal(response.status,200);assert.equal((await response.json()).imported,1);assert.equal(f.cat.load().tracks.at(-1).verification.status,"pending");
 const result=await f.request("/api/catalogue/new/review",{approved:true,reviewedBy:"fixture reviewer",evidenceUrl:"https://example.org/evidence",
 licenceNotice:"Test fixture only",confirmedInstrumental:true},undefined,{"x-scenescore-token":token});
 assert.equal(result.status,200);assert.equal(f.cat.eligible().length,3);
});

test("repeated playback acknowledgement is idempotent and never resets dwell",async t=>{
 const f=await fixture(t),s=await f.session(),base="/api/sessions/"+s.sessionId;
 const manual=await(await f.request(base+"/control",{action:"manual",mood:"warm"},s.capability)).json();
 const body={id:manual.command.id,trackId:"t-warm",success:true};
 const first=await(await f.request(base+"/playback",body,s.capability)).json();f.advance(10000);
 const repeated=await(await f.request(base+"/playback",body,s.capability)).json();
 assert.equal(repeated.state.trackStartMs,first.state.trackStartMs);assert.equal(repeated.state.playbackRevision,first.state.playbackRevision);
});

test("transcription failures cannot expose provider payloads and keep the current soundtrack",async t=>{
 const f=await fixture(t,{transcribe:async()=>{throw new Error("private-provider-payload");}}),s=await f.session();
 const response=await f.audio(s,1),body=await response.json();assert.equal(response.status,502);
 assert(!JSON.stringify(body).includes("private-provider-payload"));
 assert.equal(f.runtime.deps.sessions.get(s.sessionId).state.currentTrackId,"t-neutral");
});
