const {test}=require("node:test"),assert=require("node:assert/strict");
const {selectTrack,eligibleTrack,buildBalancedShortlist,ALL_MOODS}=require("../packages/shared/dist");
const {track}=require("./helpers.cjs");
const a=track({id:"a",intensity:0.2}),b=track({id:"b",intensity:0.8}),warm=track({id:"warm",moods:["warm"]});
test("mood filtering and closest target intensity",()=>{
 assert.equal(selectTrack("warm",0.9,[a,b,warm],null).id,"warm");
 assert.equal(selectTrack("neutral",0.9,[a,b,warm],null).id,"b");
 assert.equal(selectTrack("melancholy",0.5,[a,b,warm],null),null);
});
test("current track continuity and Next excludes current",()=>{
 assert.equal(selectTrack("neutral",0.8,[a,b],"a").id,"a");
 assert.equal(selectTrack("neutral",0.2,[a,b],"a",[],true).id,"b");
 assert.equal(selectTrack("neutral",0.2,[a],"a",[],true),null);
});
test("recent avoidance falls back if all options are recent",()=>{
 assert.equal(selectTrack("neutral",0.2,[a,b],null,["a"]).id,"b");
 assert.equal(selectTrack("neutral",0.2,[a,b],null,["a","b"]).id,"a");
});
test("ties are stable by ID",()=>assert.equal(selectTrack("neutral",0.3,[track({id:"z"}),track({id:"a"})],null).id,"a"));
for(const change of [{enabled:false},{instrumental:false},{verification:{...a.verification,status:"pending"}},
 {verification:{...a.verification,reviewedBy:null}},{licence:"CC-BY-NC-4.0"}])
 test("excludes ineligible tracks "+JSON.stringify(change),()=>assert.equal(eligibleTrack(track(change)),false));
test("CC0-only rejects CC BY even when its mood and enabled state match",()=>{
 const by=track({licence:"CC-BY-4.0",licenceUrl:"https://creativecommons.org/licenses/by/4.0/"});
 assert.equal(eligibleTrack(by,"cc0-only"),false);assert.equal(eligibleTrack(by,"cc0-and-cc-by"),true);
 assert.equal(selectTrack("warm",0.3,[{...by,enabled:false,instrumental:false,moods:["tense"]}],null),null);
});
test("balanced shortlist covers intensity extremes, retains current and deduplicates",()=>{
 const tracks=ALL_MOODS.flatMap(m=>Array.from({length:8},(_,i)=>track({id:m+"-"+i,moods:[m],intensity:i/7})));
 const list=buildBalancedShortlist(tracks,"warm-3");
 assert.equal(list.length,35);assert(list.some(t=>t.id==="warm-3"));
 for(const mood of ALL_MOODS){assert(list.some(t=>t.id===mood+"-0"));assert(list.some(t=>t.id===mood+"-7"));}
 assert.equal(new Set(list.map(t=>t.id)).size,list.length);
});
