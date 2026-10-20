/** Continuous low-pass filtering and fractional resampling; state survives worklet blocks. */
export class StreamingResampler {
 private inputIndex=0;private nextOutput=0;private previous=0;private low1=0;private low2=0;
 constructor(readonly fromRate:number,readonly toRate=16000){}
 push(input:Float32Array):Float32Array {
   const result:number[]=[],ratio=this.fromRate/this.toRate;
   const alpha=1-Math.exp(-2*Math.PI*Math.min(6000,this.toRate*0.4)/this.fromRate);
   for(const sample of input){
     this.low1+=alpha*(sample-this.low1);this.low2+=alpha*(this.low1-this.low2);
     const current=this.low2;
     while(this.nextOutput<=this.inputIndex){
       const fraction=Math.max(0,Math.min(1,this.nextOutput-(this.inputIndex-1)));
       result.push(this.previous+(current-this.previous)*fraction);this.nextOutput+=ratio;
     }
     this.previous=current;this.inputIndex++;
   }
   return new Float32Array(result);
 }
}
export function encodeWav(pcm:Float32Array):ArrayBuffer {
 const buffer=new ArrayBuffer(44+pcm.length*2),view=new DataView(buffer);
 const text=(offset:number,s:string)=>{for(let i=0;i<s.length;i++)view.setUint8(offset+i,s.charCodeAt(i));};
 text(0,"RIFF");view.setUint32(4,buffer.byteLength-8,true);text(8,"WAVE");text(12,"fmt ");
 view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,16000,true);
 view.setUint32(28,32000,true);view.setUint16(32,2,true);view.setUint16(34,16,true);text(36,"data");view.setUint32(40,pcm.length*2,true);
 for(let i=0;i<pcm.length;i++){const v=Math.max(-1,Math.min(1,pcm[i]));view.setInt16(44+i*2,Math.round(v*(v<0?32768:32767)),true);}
 return buffer;
}
export class PcmSegmenter {
 private data=new Float32Array(80000);private count=0;private samples=0;
 constructor(private emit:(wav:ArrayBuffer,startMs:number,endMs:number)=>void){}
 push(pcm:Float32Array){
   for(const value of pcm){
     this.data[this.count++]=value;
     if(this.count===this.data.length){
       const startMs=this.samples/16;this.samples+=this.count;
       let energy=0,active=0;for(const v of this.data){energy+=v*v;if(Math.abs(v)>0.004)active++;}
       if(Math.sqrt(energy/this.data.length)>0.002&&active>800)this.emit(encodeWav(this.data),startMs,this.samples/16);
       this.count=0;
     }
   }
 }
}
