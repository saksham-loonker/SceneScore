const {test}=require("node:test"),assert=require("node:assert/strict");
const {SessionStore,trimTranscript}=require("../server/dist/sessions/SessionStore");
test("unpredictable separate capabilities protect session operations",()=>{
 const store=new SessionStore(()=>0),s=store.create("live");
 assert.notEqual(s.capability,s.state.generation);assert.equal(s.capability.length,64);
 assert.equal(store.authenticate(s.state.generation,"bad"),undefined);assert.equal(store.authenticate(s.state.generation,s.capability),s);
 assert.throws(()=>store.create("live"));
});
test("closing cancels work and scrubs even retained references",()=>{
 const store=new SessionStore(()=>0),s=store.create("live");s.state.transcriptWindow=[{text:"private",revision:1,startMs:0,endMs:0}];
 s.state.decisions=[{explanation:"private"}];store.close(s.state.generation);
 assert.equal(store.size(),0);assert(s.controller.signal.aborted);assert.equal(s.state.transcriptWindow.length,0);assert.equal(s.state.decisions.length,0);
 assert.equal(store.authenticate(s.state.generation,s.capability),undefined);assert.equal(s.state.stopped,true);
});
test("heartbeats and TTL release abandoned sessions and call worker cleanup",()=>{
 let now=0,closed=0;const store=new SessionStore(()=>now,()=>closed++);
 const s=store.create("live");now=500;store.touch(s.state.generation);now=1200;assert.equal(store.evictIdle(1000).length,0);
 now=1501;assert.deepEqual(store.evictIdle(1000),[s.state.generation]);assert.equal(closed,1);
});
test("rolling window enforces elapsed age and character caps",()=>{
 const s=new SessionStore(()=>0).create("demo").state;
 s.transcriptWindow=[{text:"expired",revision:1,startMs:0,endMs:0},{text:"first",revision:2,startMs:140000,endMs:140000},
 {text:"verylong",revision:3,startMs:150000,endMs:150000}];
 trimTranscript(s,150000,120000,6);assert.equal(s.transcriptWindow.length,1);assert.equal(s.transcriptWindow[0].text,"rylong");
});

test("quiet manual sessions evict old text even while heartbeats keep the session alive",()=>{
 let now=0;const store=new SessionStore(()=>now),s=store.create("live");
 s.state.manualMood="warm";s.state.transcriptWindow=[{text:"old conversation",revision:1,startMs:0,endMs:0}];
 now=120001;store.touch(s.state.generation);store.pruneTranscripts(120000,8000);
 assert.equal(s.state.transcriptWindow.length,0);assert.equal(store.size(),1);assert.equal(s.controller.signal.aborted,false);
});
