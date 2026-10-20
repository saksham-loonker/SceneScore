const {test}=require("node:test"),assert=require("node:assert/strict");
const {createSessionState,reduceDecision,acknowledgePlayback,makePlaybackCommand,DEFAULT_APP_CONFIG,requireMinConfig,clearStreak}=require("../packages/shared/dist");
const {track}=require("./helpers.cjs");
const tracks=[track(),track({id:"warm",moods:["warm"]}),track({id:"playful",moods:["playful"]})];
function state(patch={}){return {...createSessionState("test","live",0),status:"running",currentTrackId:tracks[0].id,...patch};}
function observe(s,revision,now,changes={},extra={}){
 return reduceDecision({state:s,recommendation:{mood:"warm",intensity:0.3,confidence:0.9,explanation:"Test tone",trackId:"warm",...changes},
 nowMs:now,requestedAt:now,observationRevision:revision,catalogTracks:tracks,shortList:tracks.map(t=>t.id),...extra});
}
test("two distinct confident observations issue a command but do not apply a mood",()=>{
 const s=state();const first=observe(s,1,30000);Object.assign(s,first.newState);assert.equal(first.trackIdToPlay,null);
 const second=observe(s,2,45000);assert.equal(second.trackIdToPlay,"warm");assert.equal(second.applied,false);
 assert.equal(second.newState.currentMood,undefined);assert.equal(s.currentMood,"neutral");
});
test("duplicate revisions cannot supply the second confirmation",()=>{
 const s=state();Object.assign(s,observe(s,1,30000).newState);
 const duplicate=observe(s,1,45000);assert.equal(duplicate.rejected,true);assert.equal(duplicate.trackIdToPlay,null);
 assert.equal(duplicate.newState.confirmationCount,undefined);
});
test("dwell boundary 44999 blocks, fresh support at 45000 permits",()=>{
 const s=state({pendingMood:"warm",confirmationCount:1,lastConfirmMs:30000,lastObservationRevision:1});
 const early=observe(s,2,44999);assert(early.held);assert.equal(early.trackIdToPlay,null);Object.assign(s,early.newState);
 assert.equal(observe(s,3,45000).trackIdToPlay,"warm");
});
test("confirmed pre-dwell state has no autonomous deadline timer",()=>{
 const s=state();Object.assign(s,observe(s,1,15000).newState);Object.assign(s,observe(s,2,30000).newState);
 assert.equal(s.currentMood,"neutral");assert.equal(s.pendingPlayback,null);
 assert.equal(observe(s,2,45000).trackIdToPlay,null);
});
test("expired agreement starts a new streak instead of applying",()=>{
 const s=state({pendingMood:"warm",confirmationCount:1,lastConfirmMs:10000,lastObservationRevision:1});
 const result=observe(s,2,100000);assert.equal(result.newState.confirmationCount,1);assert.equal(result.trackIdToPlay,null);
});
test("response age is measured from request, not preceding observation",()=>{
 const result=observe(state(),1,50000,{}, {requestedAt:0});
 assert.equal(result.rejected,true);assert.equal(result.newState.pendingMood,null);
});
for(const change of [{confidence:0.79},{mood:"neutral",trackId:"t-neutral"},{trackId:"unknown"},{trackId:"playful"}])
 test("clears streak on ambiguity/same mood/invalid track "+JSON.stringify(change),()=>{
  const s=state({pendingMood:"warm",confirmationCount:1});const result=observe(s,1,30000,change);
  assert.equal(result.newState.pendingMood,null);assert.equal(result.newState.confirmationCount,0);
 });
test("a different mood replaces the streak",()=>{
 const s=state({pendingMood:"warm",confirmationCount:1,lastConfirmMs:10000});
 assert.equal(observe(s,1,20000,{mood:"playful",trackId:"playful"}).newState.confirmationCount,1);
});
test("empty catalogue never applies a confirmed mood",()=>{
 const result=observe(state({pendingMood:"warm",confirmationCount:1,lastConfirmMs:30000}),1,45000,{trackId:null},{catalogTracks:[],shortList:[]});
 assert.equal(result.rejected,true);assert.equal(result.trackIdToPlay,null);
});
test("manual mode ignores model recommendations",()=>assert.equal(observe(state({manualMood:"warm"}),1,45000).trackIdToPlay,null));
test("pending fades and commands prevent another automatic transition",()=>{
 for(const patch of [{transitionUntil:50000},{pendingPlayback:{id:"busy"}}]){
 const result=observe(state({pendingMood:"warm",confirmationCount:1,lastConfirmMs:30000,...patch}),1,45000);assert.equal(result.trackIdToPlay,null);}
});
test("failed acknowledgement preserves mood and dwell; valid acknowledgement commits both",()=>{
 const s=state();s.pendingPlayback=makePlaybackCommand(s,tracks[1],"warm",0.4,100,"manual","command");
 const fail=acknowledgePlayback(s,"command","warm",false,1000);assert.equal(fail.currentMood,undefined);assert.equal(fail.trackStartMs,undefined);
 const success=acknowledgePlayback(s,"command","warm",true,1000);assert.equal(success.currentMood,"warm");
 assert.equal(success.trackStartMs,1000);assert.equal(success.transitionUntil,6000);assert.equal(success.playbackRevision,1);
});
test("rejects fabricated or obsolete playback acknowledgements",()=>{
 const s=state();s.pendingPlayback=makePlaybackCommand(s,tracks[1],"warm",0.3,0,"manual","command");
 assert.throws(()=>acknowledgePlayback(s,"other","warm",true,1));assert.throws(()=>acknowledgePlayback(s,"command","playful",true,1));
 s.controlRevision++;assert.throws(()=>acknowledgePlayback(s,"command","warm",true,1));
});
for(const patch of [{confirmationsRequired:1},{minTrackDurationMs:44999},{crossfadeMs:1000},{confidenceThreshold:0.1},{moodIntervalMs:100},{defaultVolume:NaN}])
 test("cannot weaken stability settings "+JSON.stringify(patch),()=>assert.throws(()=>requireMinConfig({...DEFAULT_APP_CONFIG,...patch})));
