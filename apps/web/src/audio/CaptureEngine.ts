export interface CaptureSegment {audio:string;segmentId:string;startMs:number;endMs:number;}
export class CaptureEngine {
 private stream:MediaStream|null=null;private source:MediaStreamAudioSourceNode|null=null;
 private node:AudioWorkletNode|null=null;private sink:GainNode|null=null;private worker:Worker|null=null;
 private generation=0;private sequence=0;
 constructor(private context:AudioContext,private onSegment:(segment:CaptureSegment)=>void,private onLost:()=>void=()=>{}){}
 async start(){
   const generation=++this.generation;
   const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:false},video:false});
   if(generation!==this.generation){stream.getTracks().forEach(t=>t.stop());return false;}
   this.stream=stream;
   try{
     await this.context.audioWorklet.addModule("/capture.worklet.js");
     if(generation!==this.generation)return false;
     this.worker=new Worker(new URL("./pcm.worker.ts",import.meta.url),{type:"module"});
     this.worker.postMessage({sampleRate:this.context.sampleRate});
     this.worker.onmessage=(event:MessageEvent)=>{
       if(generation!==this.generation)return;
       const bytes=new Uint8Array(event.data.wav);let binary="";
       for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
       this.onSegment({audio:btoa(binary),segmentId:"seg-"+(++this.sequence),startMs:event.data.startMs,endMs:event.data.endMs});
     };
     this.worker.onerror=()=>{if(generation===this.generation){this.stop();this.onLost();}};
     this.source=this.context.createMediaStreamSource(stream);
     this.node=new AudioWorkletNode(this.context,"scene-capture",{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]});
     this.sink=this.context.createGain();this.sink.gain.value=0;
     this.node.port.onmessage=event=>{
       if(generation===this.generation&&this.worker){const pcm=event.data.pcm as Float32Array;this.worker.postMessage({pcm},[pcm.buffer]);}
     };
     this.source.connect(this.node);this.node.connect(this.sink);this.sink.connect(this.context.destination);
     for(const track of stream.getTracks())track.onended=()=>{if(generation===this.generation){this.stop();this.onLost();}};
     return true;
   }catch(err){this.stop();throw err;}
 }
 stop(){
   this.generation++;
   const stream=this.stream;this.stream=null;
   stream?.getTracks().forEach(t=>{t.onended=null;t.stop();});
   if(this.node){this.node.port.onmessage=null;this.node.disconnect();this.node=null;}
   this.source?.disconnect();this.source=null;this.sink?.disconnect();this.sink=null;
   this.worker?.terminate();this.worker=null;
 }
}
