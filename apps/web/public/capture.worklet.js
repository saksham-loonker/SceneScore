class SceneCaptureProcessor extends AudioWorkletProcessor {
 constructor(){super();this.samples=new Float32Array(2048);this.position=0;}
 process(inputs,outputs){
   const channels=inputs[0];
   if(channels?.length){
     for(let i=0;i<channels[0].length;i++){
       let sample=0;for(const channel of channels)sample+=channel[i]/channels.length;
       this.samples[this.position++]=sample;
       if(this.position===this.samples.length){const pcm=this.samples;this.port.postMessage({pcm},[pcm.buffer]);this.samples=new Float32Array(2048);this.position=0;}
     }
   }
   for(const output of outputs)for(const channel of output)channel.fill(0);
   return true;
 }
}
registerProcessor("scene-capture",SceneCaptureProcessor);
