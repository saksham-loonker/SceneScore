const {test}=require("node:test"),assert=require("node:assert/strict");
const {web,deferred}=require("./helpers.cjs");
const {createSessionState}=require("../packages/shared/dist");
class Param{value=0;setValueAtTime(v){this.value=v;}cancelScheduledValues(){}setValueCurveAtTime(v){this.value=v.at(-1);}}
class Context{
 state="running";currentTime=0;destination={};closed=false;
 createGain(){return {gain:new Param(),connect(){},disconnect(){}};}
 createMediaElementSource(){return {connect(){},disconnect(){}};}
 async resume(){}async close(){this.closed=true;}
}
class Audio extends EventTarget{src="";readyState=4;paused=true;load(){}async play(){this.paused=false;}pause(){this.paused=true;}removeAttribute(){this.src="";}}
async function setup(t,options={}){
 const originals={fetch:global.fetch,Audio:global.Audio,AudioContext:global.AudioContext,
 navigator:Object.getOwnPropertyDescriptor(globalThis,"navigator"),performance:Object.getOwnPropertyDescriptor(globalThis,"performance")};
 let now=0,micCalls=0;const requests=[];
 const config={sttProvider:"local-whisper",sttModel:"tiny",liveAvailable:true,localAudio:true,writeToken:"write",
 timings:{moodIntervalMs:15000,minTrackDurationMs:45000,crossfadeMs:5000},privacyLinks:{}};
 const demoTracks=["neutral","warm","playful"].map(mood=>({id:"demo-"+mood,title:"Synthetic "+mood,creator:"Test procedural",
 moods:[mood],intensity:0.3,instrumental:true,enabled:true,synthetic:true,durationSeconds:10,audioUrl:"/demo/"+mood}));
 const state=createSessionState("live","live",0);
 global.fetch=async(url,request={})=>{
  requests.push({url,request});
  if(options.fetch){const result=options.fetch(url,request);if(result)return result;}
  if(url==="/api/config")return Response.json(config);
  if(url==="/api/catalogue")return Response.json({tracks:[]});
  if(url==="/api/demo/catalogue")return Response.json({tracks:demoTracks});
  if(url==="/api/sessions")return Response.json({sessionId:"live",capability:"test-capability",state,status:"starting"});
  if(url.endsWith("/status"))return Response.json({state,status:"ready",stt:{ready:true,error:null}});
  if(url.endsWith("/control"))return Response.json({state,command:null});
  if(url.endsWith("/stop"))return Response.json({stopped:true});
  if(url.endsWith("/heartbeat"))return Response.json({alive:true});
  throw new Error("Unexpected request "+url);
 };
 global.Audio=Audio;global.AudioContext=Context;
 Object.defineProperty(globalThis,"performance",{configurable:true,value:{now:()=>now}});
 Object.defineProperty(globalThis,"navigator",{configurable:true,value:{mediaDevices:{getUserMedia(){micCalls++;return options.permission?options.permission.promise:Promise.reject(new Error("Unexpected microphone request"));}}}});
 const {SceneController}=await web("SceneController"),controller=new SceneController();await controller.init();
 t.after(()=>{controller.stop();global.fetch=originals.fetch;global.Audio=originals.Audio;global.AudioContext=originals.AudioContext;
 Object.defineProperty(globalThis,"navigator",originals.navigator);Object.defineProperty(globalThis,"performance",originals.performance);});
 return {controller,requests,get micCalls(){return micCalls;},setTime(v){now=v;}};
}
const flush=()=>new Promise(r=>setImmediate(r));
async function startWithMockTimers(t,f){
 t.mock.timers.enable({apis:["setTimeout","setInterval"]});
 f.controller.enableSynthetic(true);const start=f.controller.start();
 for(let i=0;i<8;i++){await flush();t.mock.timers.tick(0);}
 await start;
}
test("Demo starts real playback/selection without any microphone, session or provider request",async t=>{
 const f=await setup(t);f.controller.enableSynthetic(true);await f.controller.start();
 assert.equal(f.controller.snapshot().status,"running");assert.equal(f.controller.snapshot().runtime.currentTrackId,"demo-neutral");
 assert.equal(f.micCalls,0);assert(!f.requests.some(v=>v.url==="/api/sessions"||v.url.includes("openrouter")));
 const engine=f.controller.engine;assert.equal(engine.current.element.paused,false);
 f.controller.toggleMute();assert.equal(engine.masterGain.gain.value,0);f.controller.setVolume(0.2);f.controller.toggleMute();assert.equal(engine.masterGain.gain.value,0.2);
 f.controller.stop();assert.equal(engine.masterGain.gain.value,0);assert.equal(f.controller.snapshot().status,"stopped");assert.equal(f.controller.snapshot().runtime.decisions.length,0);
});
test("Demo observations use real confirmations/dwell and only commit after playback starts",async t=>{
 const f=await setup(t);await startWithMockTimers(t,f);
 const c=f.controller,epoch=c.epoch;
 f.setTime(15000);await c.demoObservation("warm",0.9,"Fixture tone",epoch);assert.equal(c.snapshot().runtime.currentMood,"neutral");
 f.setTime(30000);await c.demoObservation("warm",0.9,"Fixture tone",epoch);assert.equal(c.snapshot().runtime.currentMood,"neutral");assert.equal(c.snapshot().runtime.confirmationCount,2);
 f.setTime(45000);const changing=c.demoObservation("warm",0.9,"Fixture tone",epoch);await flush();
 assert.equal(c.snapshot().runtime.currentMood,"warm");assert.equal(c.snapshot().fading,true);
 t.mock.timers.tick(5000);await changing;assert.equal(c.snapshot().fading,false);
 f.setTime(60000);await c.demoObservation("playful",0.4,"Ambiguous",epoch);assert.equal(c.snapshot().runtime.currentMood,"warm");
});
test("manual Demo mood bypasses dwell; Auto requires fresh observations",async t=>{
 const f=await setup(t);await startWithMockTimers(t,f);
 f.controller.control("manual","playful");await flush();assert.equal(f.controller.snapshot().runtime.currentMood,"playful");
 assert.equal(f.controller.snapshot().runtime.manualMood,"playful");t.mock.timers.tick(5000);await flush();
 f.controller.control("auto");await flush();assert.equal(f.controller.snapshot().runtime.manualMood,"auto");
 assert.equal(f.controller.snapshot().runtime.pendingMood,null);assert.equal(f.controller.snapshot().runtime.confirmationCount,0);
});
test("mode selection stops and does not request microphone or create Live session",async t=>{
 const f=await setup(t);f.controller.selectMode("live");assert.equal(f.controller.snapshot().status,"idle");assert.equal(f.micCalls,0);
 assert.equal(f.requests.filter(v=>v.url==="/api/sessions").length,0);
});
test("Stop during readiness retains the capability early and closes startup without requesting microphone",async t=>{
 const readiness=deferred();const f=await setup(t,{fetch:url=>url.endsWith("/status")?readiness.promise:null});
 f.controller.selectMode("live");const start=f.controller.start();
 while(!f.requests.some(v=>v.url.endsWith("/status")))await flush();
 f.controller.stop();readiness.resolve(Response.json({stt:{ready:true,error:null}}));await start;
 assert.equal(f.micCalls,0);assert(f.requests.some(v=>v.url.endsWith("/stop")&&v.request.headers["X-SceneScore-Session"]==="test-capability"));
 assert.equal(f.controller.snapshot().status,"stopped");
});
test("Stop during permission prompt discards the late stream and never restarts capture",async t=>{
 const permission=deferred();let tracksStopped=0;const f=await setup(t,{permission});
 f.controller.selectMode("live");const start=f.controller.start();while(f.micCalls===0)await flush();
 f.controller.stop();permission.resolve({getTracks:()=>[{stop(){tracksStopped++;}}]});await start;
 assert.equal(tracksStopped,1);assert.equal(f.controller.snapshot().status,"stopped");
 assert(!f.requests.some(v=>v.url.endsWith("/audio")));
});
test("late backend session creation is closed after Stop without starting capture",async t=>{
 const created=deferred(),f=await setup(t,{fetch:url=>url==="/api/sessions"?created.promise:null});
 f.controller.selectMode("live");const start=f.controller.start();while(!f.requests.some(v=>v.url==="/api/sessions"))await flush();
 f.controller.stop();created.resolve(Response.json({sessionId:"late",capability:"late-cap",state:createSessionState("late","live",0)}));await start;
 assert.equal(f.micCalls,0);assert(f.requests.some(v=>v.url==="/api/sessions/late/stop"));assert.equal(f.controller.snapshot().status,"stopped");
});

test("explicit Resume retries blocked initial audio without locking the mood override",async t=>{
 const f=await setup(t);let blocked=true;
 global.Audio=class extends Audio{async play(){if(blocked)throw new Error("Autoplay blocked");return super.play();}};
 f.controller.enableSynthetic(true);await f.controller.start();
 assert.equal(f.controller.snapshot().runtime.currentTrackId,null);assert(f.controller.snapshot().error);
 blocked=false;await f.controller.resume();assert.equal(f.controller.snapshot().runtime.currentTrackId,"demo-neutral");
 assert.equal(f.controller.snapshot().runtime.manualMood,"auto");assert.equal(f.controller.snapshot().error,null);
});
