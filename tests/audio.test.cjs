const {test}=require("node:test"),assert=require("node:assert/strict");
const {web,deferred}=require("./helpers.cjs");
class Param{
 value=0;calls=[];
 setValueAtTime(value,time){this.value=value;this.calls.push({type:"value",value,time});}
 cancelScheduledValues(time){this.calls.push({type:"cancel",time});}
 setValueCurveAtTime(value,time,duration){this.calls.push({type:"curve",value:[...value],time,duration});this.value=value.at(-1);}
}
class FakeAudio extends EventTarget{
 readyState=4;src="";paused=true;loop=false;volume=1;
 load(){if(this.src)queueMicrotask(()=>this.dispatchEvent(new Event("canplay")));}
 async play(){if(this.fail)throw new Error("blocked");this.paused=false;}
 pause(){this.paused=true;}removeAttribute(){this.src="";}
}
function context(){
 return {currentTime:0,destination:{},state:"running",async resume(){},async close(){},
 createGain(){return {gain:new Param(),connect(){},disconnect(){}};},
 createMediaElementSource(){return {connect(){},disconnect(){}};}};
}
test("production equal-power curves include headroom and complementary power",async()=>{
 const {equalPowerCurve}=await web("audio/PlaybackEngine");
 const a=equalPowerCurve("out"),b=equalPowerCurve("in");
 assert(Math.abs(a[0]-0.7)<1e-6);assert.equal(b[0],0);assert(Math.abs(b.at(-1)-0.7)<1e-6);
 for(let i=0;i<a.length;i++)assert(Math.abs(a[i]**2+b[i]**2-0.49)<1e-6);
});
test("real engine keeps outgoing until five seconds, routes mute and volume to the master",async t=>{
 t.mock.timers.enable({apis:["setTimeout"]});
 const {PlaybackEngine}=await web("audio/PlaybackEngine"),elements=[];
 const engine=new PlaybackEngine(context(),()=>{const el=new FakeAudio();elements.push(el);return el;});
 const first=await engine.play("/first");t.mock.timers.tick(0);await first.finished;
 assert.equal(engine.masterGain.gain.value,0.08);assert(elements[0].loop);
 const next=await engine.play("/second");assert.equal(elements[0].paused,false);assert(engine.fading);
 const curve=engine.current.gain.gain.calls.find(c=>c.type==="curve");assert.equal(curve.duration,5);assert(Math.abs(curve.value.at(-1)-0.7)<1e-6);
 engine.setVolume(0.21);engine.setMute(true);assert.equal(engine.masterGain.gain.value,0);
 engine.setVolume(0.37);assert.equal(engine.masterGain.gain.value,0);engine.setMute(false);assert.equal(engine.masterGain.gain.value,0.37);
 t.mock.timers.tick(4999);assert.equal(elements[0].paused,false);
 t.mock.timers.tick(1);await next.finished;assert.equal(elements[0].paused,true);assert.equal(engine.fading,false);engine.stop();
});
test("failed incoming play preserves outgoing deck and does not schedule its fade",async()=>{
 const {PlaybackEngine}=await web("audio/PlaybackEngine");let count=0;
 const engine=new PlaybackEngine(context(),()=>{const el=new FakeAudio();el.fail=++count===2;return el;});
 const first=await engine.play("/first");await first.finished;
 const old=engine.current,before=old.gain.gain.calls.length;
 await assert.rejects(engine.play("/bad"));assert.equal(engine.current,old);assert.equal(old.element.paused,false);
 assert.equal(old.gain.gain.calls.length,before);engine.stop();
});
test("Stop during loading cancels the promise and silences immediately",async()=>{
 const {PlaybackEngine}=await web("audio/PlaybackEngine");const el=new FakeAudio();el.readyState=0;el.load=()=>{};
 const engine=new PlaybackEngine(context(),()=>el);const promise=engine.play("/slow");
 const check=assert.rejects(promise,/cancelled/);engine.stop();assert.equal(engine.masterGain.gain.value,0);await check;
});
test("PCM streaming resampling has the same phase across arbitrary blocks",async()=>{
 const {StreamingResampler}=await web("audio/pcm");const input=Float32Array.from({length:48000},(_,i)=>Math.sin(i*2*Math.PI*440/48000));
 const a=new StreamingResampler(48000).push(input),r=new StreamingResampler(48000),blocks=[];
 for(let i=0;i<input.length;i+=127)blocks.push(...r.push(input.subarray(i,i+127)));
 assert.equal(a.length,16000);assert.equal(blocks.length,a.length);for(let i=0;i<a.length;i++)assert.equal(blocks[i],a[i]);
});
test("PCM worker logic emits independently decodable WAVs and skips silence",async()=>{
 const {PcmSegmenter}=await web("audio/pcm"),{validateCaptureWav}=require("../server/dist/catalogue/audioMetadata");
 const results=[];const segmenter=new PcmSegmenter((wav,startMs,endMs)=>results.push({wav,startMs,endMs}));
 segmenter.push(new Float32Array(80000));assert.equal(results.length,0);
 segmenter.push(Float32Array.from({length:160000},(_,i)=>Math.sin(i*2*Math.PI*440/16000)*0.2));
 assert.equal(results.length,2);for(const {wav}of results)validateCaptureWav(Buffer.from(wav));
 assert.equal(results[0].startMs,5000);assert.equal(results[1].endMs,15000);
});
test("capture Stop handles a permission grant that arrives afterwards",async t=>{
 const {CaptureEngine}=await web("audio/CaptureEngine"),permission=deferred();let stopped=0;
 const old=Object.getOwnPropertyDescriptor(globalThis,"navigator");
 Object.defineProperty(globalThis,"navigator",{configurable:true,value:{mediaDevices:{getUserMedia:()=>permission.promise}}});
 t.after(()=>Object.defineProperty(globalThis,"navigator",old));
 const engine=new CaptureEngine(context(),()=>assert.fail("No segment after Stop"));
 const pending=engine.start();engine.stop();permission.resolve({getTracks:()=>[{stop(){stopped++;}}]});
 assert.equal(await pending,false);assert.equal(stopped,1);
});
