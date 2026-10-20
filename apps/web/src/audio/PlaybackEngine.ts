export interface PlayingDeck {element:HTMLAudioElement;source:MediaElementAudioSourceNode;gain:GainNode;}
export function equalPowerCurve(direction:"in"|"out",headroom=0.7):Float32Array {
 return Float32Array.from({length:128},(_,i)=>headroom*(direction==="in"?Math.sin(i/127*Math.PI/2):Math.cos(i/127*Math.PI/2)));
}
export class PlaybackEngine {
 readonly masterGain:GainNode;
 current:PlayingDeck|null=null;outgoing:PlayingDeck|null=null;incoming:PlayingDeck|null=null;
 fading=false;loading=false;volume=0.08;muted=false;
 private generation=0;private cancelLoad:(()=>void)|null=null;
 private finishFade:(()=>void)|null=null;
 private released=new WeakSet<PlayingDeck>();
 constructor(readonly context:AudioContext,private makeAudio:()=>HTMLAudioElement=()=>new Audio()){
   this.masterGain=context.createGain();this.masterGain.gain.value=this.volume;this.masterGain.connect(context.destination);
 }
 setVolume(value:number){this.volume=Math.max(0,Math.min(1,value));this.applyGain();}
 setMute(value:boolean){this.muted=value;this.applyGain();}
 private applyGain(){const p=this.masterGain.gain;p.cancelScheduledValues(this.context.currentTime);p.setValueAtTime(this.muted?0:this.volume,this.context.currentTime);}
 async play(url:string):Promise<{startedAtMs:number;finished:Promise<void>}> {
   if(this.loading||this.fading)throw new Error("Wait for the current transition");
   const generation=this.generation;this.loading=true;
   const element=this.makeAudio(),source=this.context.createMediaElementSource(element),gain=this.context.createGain();
   const incoming={element,source,gain};this.incoming=incoming;
   gain.gain.value=0;source.connect(gain);gain.connect(this.masterGain);
   element.preload="auto";element.loop=true;element.volume=1;
   try{
     await new Promise<void>((resolve,reject)=>{
       const done=(err?:Error)=>{clearTimeout(timer);element.removeEventListener("canplay",ready);element.removeEventListener("error",error);this.cancelLoad=null;err?reject(err):resolve();};
       const ready=()=>done(),error=()=>done(new Error("Audio could not load; current track preserved"));
       const timer=setTimeout(()=>done(new Error("Audio loading timed out")),12000);
       this.cancelLoad=()=>done(new Error("Playback cancelled"));
       element.addEventListener("canplay",ready);element.addEventListener("error",error);
       element.src=url;element.load();if(element.readyState>=3)done();
     });
     if(generation!==this.generation)throw new Error("Playback cancelled");
     await new Promise<void>((resolve,reject)=>{
       const done=(error?:unknown)=>{clearTimeout(timer);this.cancelLoad=null;error?reject(error):resolve();};
       const timer=setTimeout(()=>done(new Error("Audio playback timed out")),12000);
       this.cancelLoad=()=>done(new Error("Playback cancelled"));
       element.play().then(()=>done(),done);
     });
     if(generation!==this.generation)throw new Error("Playback cancelled");
     const old=this.current;this.outgoing=old;this.current=incoming;this.incoming=null;
     this.loading=false;this.fading=!!old;
     const now=this.context.currentTime;
     if(old){
       old.gain.gain.cancelScheduledValues(now);
       old.gain.gain.setValueCurveAtTime(equalPowerCurve("out"),now,5);
       incoming.gain.gain.setValueCurveAtTime(equalPowerCurve("in"),now,5);
     }else gain.gain.setValueAtTime(0.7,now);
     const startedAtMs=performance.now();
     const finished=new Promise<void>(resolve=>{
       const finish=()=>{clearTimeout(timer);if(this.finishFade===finish)this.finishFade=null;
         if(old)this.release(old);if(this.outgoing===old)this.outgoing=null;
         if(generation===this.generation)this.fading=false;resolve();};
       const timer=setTimeout(finish,old?5000:0);this.finishFade=finish;
     });
     return {startedAtMs,finished};
   }catch(err){this.loading=false;this.release(incoming);if(this.incoming===incoming)this.incoming=null;throw err;}
 }
 private release(deck:PlayingDeck){
   if(this.released.has(deck))return;this.released.add(deck);
   deck.element.pause();deck.element.removeAttribute("src");deck.element.load();deck.source.disconnect();deck.gain.disconnect();
 }
 stop(){
   this.generation++;this.masterGain.gain.cancelScheduledValues(this.context.currentTime);this.masterGain.gain.setValueAtTime(0,this.context.currentTime);
   this.cancelLoad?.();this.cancelLoad=null;
   const decks=new Set([this.current,this.outgoing,this.incoming]);this.current=null;this.outgoing=null;this.incoming=null;
   this.finishFade?.();this.finishFade=null;
   for(const deck of decks)if(deck)this.release(deck);
   this.fading=false;this.loading=false;
 }
 async resume(){await this.context.resume();this.applyGain();}
}
