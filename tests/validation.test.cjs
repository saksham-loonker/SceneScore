const {test}=require("node:test"),assert=require("node:assert/strict");
const {MusicRecommendationSchema,TrackSchema,CatalogueManifestSchema,parseRecommendation,ALL_MOODS}=require("../packages/shared/dist");
const {track}=require("./helpers.cjs");
const rec={mood:"warm",intensity:0.3,confidence:0.9,explanation:"Friendly overall tone",trackId:null};
for(const mood of ALL_MOODS)for(const n of [0,1])test("accepts "+mood+" at numeric boundary "+n,()=>assert.doesNotThrow(()=>MusicRecommendationSchema.parse({...rec,mood,intensity:n,confidence:n})));
for(const bad of [{mood:"happy"},{intensity:"0.3"},{intensity:-0.1},{intensity:1.1},{intensity:NaN},{confidence:Infinity},
 {confidence:-1},{explanation:"  "},{explanation:"x".repeat(241)},{command:"execute"},{trackId:"https://invented.invalid/audio"}])
 test("rejects malformed recommendation "+JSON.stringify(bad),()=>assert.throws(()=>MusicRecommendationSchema.parse({...rec,...bad})));
test("rejects missing required keys",()=>assert.throws(()=>MusicRecommendationSchema.parse({mood:"warm"})));
test("strict parser rejects fences and trailing executable text",()=>{
 for(const text of ["```json\n"+JSON.stringify(rec)+"\n```",JSON.stringify(rec)+"; run()","x".repeat(9000)])assert.throws(()=>parseRecommendation(text,[]));
});
test("parser enforces offered membership and matching mood",()=>{
 const t=track({id:"warm",moods:["warm"]});
 assert.equal(parseRecommendation(JSON.stringify({...rec,trackId:"warm"}),[t]).trackId,"warm");
 assert.throws(()=>parseRecommendation(JSON.stringify({...rec,trackId:"unknown"}),[t]));
 assert.throws(()=>parseRecommendation(JSON.stringify({...rec,mood:"tense",trackId:"warm"}),[t]));
});
test("track schema rejects unsafe paths, mismatched licences and incomplete approval",()=>{
 for(const changes of [{relativeAudioPath:"../private"},{relativeAudioPath:"C:\\private"},{sourceUrl:"javascript:alert(1)"},
 {sha256:"abc"},{licence:"CC-BY-NC-4.0"},{licenceUrl:"https://example.org/wrong"},
 {verification:{...track().verification,reviewedBy:null}}])assert.throws(()=>TrackSchema.parse(track(changes)));
});
test("manifest rejects duplicate IDs and duplicate audio hashes",()=>{
 assert.throws(()=>CatalogueManifestSchema.parse({schemaVersion:1,tracks:[track(),track()]}));
 assert.throws(()=>CatalogueManifestSchema.parse({schemaVersion:1,tracks:[track(),track({id:"other"})]}));
});
