import {test,expect,type Page} from "@playwright/test";
async function instrument(page:Page){
 await page.addInitScript(()=>{
   const log={micCalls:0,contexts:[] as AudioContext[],gains:[] as GainNode[],elements:[] as HTMLAudioElement[],streams:[] as MediaStream[]};
   (window as any).__sceneTest=log;
   const mic=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
   navigator.mediaDevices.getUserMedia=async options=>{log.micCalls++;const stream=await mic(options);log.streams.push(stream);return stream;};
   const Context=window.AudioContext;
   window.AudioContext=class extends Context{
     constructor(...args:ConstructorParameters<typeof AudioContext>){super(...args);log.contexts.push(this);}
     createGain(){const gain=super.createGain();log.gains.push(gain);return gain;}
   };
   const NativeAudio=window.Audio;
   (window as any).Audio=function(){const audio=new NativeAudio();log.elements.push(audio);return audio;};
 });
}
test.beforeEach(async({page})=>{await instrument(page);});
test("Demo produces real audio, master volume/mute work, Stop silences everything",async({page})=>{
 const external:string[]=[];page.on("request",r=>{if(!r.url().startsWith("http://127.0.0.1:13101"))external.push(r.url());});
 await page.goto("/");await expect(page.getByRole("heading",{level:1})).toContainText("conversation");
 await page.getByLabel("Enable synthetic demo audio").check();await page.getByRole("button",{name:"Start",exact:true}).click();
 await expect(page.getByTestId("current-track")).toContainText("Neutral synthetic pad");
 expect(await page.evaluate(()=>(window as any).__sceneTest.micCalls)).toBe(0);
 expect(await page.evaluate(()=>(window as any).__sceneTest.elements[0].paused)).toBe(false);
 await expect.poll(()=>page.evaluate(()=>{
   const log=(window as any).__sceneTest,ctx=log.contexts[0] as AudioContext;
   if(!log.analyser){log.analyser=ctx.createAnalyser();log.gains[0].connect(log.analyser);}
   const samples=new Float32Array(log.analyser.fftSize);log.analyser.getFloatTimeDomainData(samples);
   return samples.some(v=>Math.abs(v)>0.00001);
 })).toBe(true);
 await page.locator("#volume").focus();await page.keyboard.press("Home");
 for(let i=0;i<23;i++)await page.keyboard.press("ArrowRight");
 await expect(page.locator("output[for=volume]")).toHaveText("23%");
 await page.getByRole("button",{name:"Mute music only",exact:true}).click();
 expect(await page.evaluate(()=>(window as any).__sceneTest.gains[0].gain.value)).toBe(0);
 await page.getByRole("button",{name:"Unmute music",exact:true}).click();
 expect(await page.evaluate(()=>(window as any).__sceneTest.gains[0].gain.value)).toBeCloseTo(0.23);
 await page.getByRole("button",{name:"Stop",exact:true}).click();await expect(page.getByTestId("current-track")).toHaveText("No track playing");
 expect(await page.evaluate(()=>(window as any).__sceneTest.elements.every((e:HTMLAudioElement)=>e.paused))).toBe(true);
 expect(external).toEqual([]);
});
test("Demo timeline confirms twice, holds until dwell, and applies the crossfade",async({page})=>{
 await page.clock.install();await page.goto("/");await page.getByLabel("Enable synthetic demo audio").check();
 await page.getByRole("button",{name:"Start",exact:true}).click();await expect(page.getByTestId("current-mood")).toHaveText("neutral");
 await expect(page.getByTestId("current-track")).toContainText("Neutral synthetic pad");
 await page.clock.runFor(15001);await expect(page.getByRole("list").filter({has:page.getByText("Friendly plans",{exact:true})})).toBeVisible();
 await expect(page.getByTestId("current-mood")).toHaveText("neutral");
 await page.clock.runFor(15000);await expect(page.getByText("Confirmed; holding until 45-second minimum dwell",{exact:true})).toBeVisible();
 await expect(page.getByTestId("current-mood")).toHaveText("neutral");
 await page.clock.runFor(15000);await expect(page.getByTestId("current-mood")).toHaveText("warm");
 await expect(page.getByText("Crossfading over 5 seconds",{exact:true})).toBeVisible();
 await page.clock.runFor(5000);await expect(page.getByText("Crossfading over 5 seconds",{exact:true})).toHaveCount(0);
 await page.getByRole("button",{name:"Stop",exact:true}).click();
});
test("manual fades retain outgoing audio for the real five seconds",async({page})=>{
 await page.goto("/");await page.getByLabel("Enable synthetic demo audio").check();
 await page.getByRole("button",{name:"Start",exact:true}).click();await expect(page.getByTestId("current-track")).toContainText("Neutral");
 await page.getByLabel("Mood direction").selectOption("playful");await expect(page.getByTestId("current-mood")).toHaveText("playful");
 await expect(page.getByText("Crossfading over 5 seconds",{exact:true})).toBeVisible();
 expect(await page.evaluate(()=>(window as any).__sceneTest.elements[0].paused)).toBe(false);
 await expect.poll(()=>page.evaluate(()=>(window as any).__sceneTest.elements[0].paused),{timeout:8000}).toBe(true);
 await page.getByLabel("Mood direction").selectOption("auto");
 await page.getByRole("button",{name:"Stop",exact:true}).click();
});
test("mode switch stops; selecting Live alone never captures",async({page})=>{
 await page.goto("/");await page.getByRole("button",{name:"Live",exact:true}).click();
 expect(await page.evaluate(()=>(window as any).__sceneTest.micCalls)).toBe(0);
 await expect(page.getByRole("button",{name:"Start",exact:true})).toBeEnabled();
 await expect(page.getByTestId("current-track")).toHaveText("No track playing");
});
test("live capture sends complete WAV chunks, then Stop ends tracks and submissions",async({page})=>{
 const state={generation:"fixture",mode:"live",status:"ready",manualMood:"auto",currentMood:"neutral",currentIntensity:0.3,
 currentTrackId:null,trackStartMs:0,playbackRevision:0,controlRevision:0,transcriptRevision:0,lastSubmittedRevision:0,
 lastObservationRevision:0,pendingMood:null,pendingConfidence:0,confirmationCount:0,lastConfirmMs:0,decisions:[],
 transcriptWindow:[],stopped:false,catalogueVersion:"fixture",pendingPlayback:null,transitionUntil:0,recentTrackIds:[]};
 let chunks=0;
 await page.route("**/api/config",async route=>{
   const response=await route.fetch();const body=await response.json();await route.fulfill({json:{...body,liveAvailable:true}});
 });
 await page.route("**/api/sessions",route=>route.fulfill({json:{sessionId:"fixture",capability:"test-only",status:"ready",state}}));
 await page.route("**/api/sessions/fixture/**",async route=>{
   const url=route.request().url();
   if(url.endsWith("/audio")){
     const body=route.request().postDataJSON();const wav=Buffer.from(body.audio,"base64");
     expect(wav.subarray(0,4).toString()).toBe("RIFF");expect(wav.subarray(8,12).toString()).toBe("WAVE");
     expect(wav.readUInt32LE(24)).toBe(16000);expect(wav.readUInt16LE(22)).toBe(1);expect(wav.readUInt16LE(34)).toBe(16);
     expect(wav.readUInt32LE(40)).toBe(wav.length-44);chunks++;
     return route.fulfill({json:{accepted:true,revision:chunks}});
   }
   if(url.endsWith("/status"))return route.fulfill({json:{status:"ready",state,stt:{ready:true,error:null}}});
   return route.fulfill({json:{state,command:null,alive:true,stopped:true}});
 });
 await page.goto("/");await page.getByRole("button",{name:"Live",exact:true}).click();
 await page.getByRole("button",{name:"Start",exact:true}).click();
 await expect(page.getByText("listening",{exact:true})).toBeVisible();
 await expect.poll(()=>chunks,{timeout:12000}).toBeGreaterThan(0);
 await page.getByRole("button",{name:"Stop",exact:true}).click();
 expect(await page.evaluate(()=>(window as any).__sceneTest.streams.every((s:MediaStream)=>s.getTracks().every(t=>t.readyState==="ended")))).toBe(true);
 const before=chunks;await page.waitForTimeout(5500);expect(chunks).toBe(before);
});
