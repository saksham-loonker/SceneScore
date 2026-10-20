const {test}=require("node:test"),assert=require("node:assert/strict"),path=require("path");
const {config,validateConfig,ROOT}=require("../server/dist/config");
const {retryAfter}=require("../server/dist/services/http");
test("model default and asset paths resolve from the workspace root",()=>{
 const c=config();assert.equal(c.openRouterModel,"nvidia/nemotron-3.5-super-vl:free");
 assert.equal(ROOT,path.resolve(__dirname,".."));assert.equal(c.whisperModelDir,path.join(ROOT,"models/whisper-tiny"));
 assert.equal(c.catalogueManifest,path.join(ROOT,"catalogue/manifest.json"));
});
for(const bad of [{port:1.5},{port:Infinity},{host:"0.0.0.0"},{sttProvider:"automatic-cloud"},{catalogueLicenceMode:"anything"},
 {transcriptMaxChars:8001},{transcriptWindowMs:120001},{openRouterBaseUrl:"https://example.org/api?key=secret"},
 {sttBaseUrl:"file:///tmp"},{whisperModel:"tiny.en",sttLanguage:"hi"}])
 test("configuration rejects "+JSON.stringify(bad),()=>assert.throws(()=>validateConfig({...config(),...bad})));
test("malformed Retry-After cannot disable backoff",()=>{
 assert.equal(retryAfter(new Response("",{headers:{"retry-after":"invalid-date"}})),15000);
 assert.equal(retryAfter(new Response("",{headers:{"retry-after":"30"}})),30000);
 assert.equal(retryAfter(new Response("",{headers:{"retry-after":"10000"}})),300000);
});
