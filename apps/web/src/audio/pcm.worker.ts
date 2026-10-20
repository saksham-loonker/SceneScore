import {StreamingResampler,PcmSegmenter} from "./pcm";
let resampler:StreamingResampler|null=null;
const segmenter=new PcmSegmenter((wav,startMs,endMs)=>postMessage({wav,startMs,endMs},{transfer:[wav]}));
self.onmessage=(event:MessageEvent)=>{
 if(event.data.sampleRate){resampler=new StreamingResampler(event.data.sampleRate);return;}
 if(event.data.pcm&&resampler)segmenter.push(resampler.push(event.data.pcm));
};
