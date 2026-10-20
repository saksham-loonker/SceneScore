/** Small bounded readers for supported local audio. Actual playback is checked by the browser. */
export function inspectAudio(b:Buffer):{extension:string;mime:string;durationSeconds:number} {
 if(b.length<44)throw new Error("Audio file too short");
 if(b.toString("ascii",0,4)==="RIFF"&&b.toString("ascii",8,12)==="WAVE"){
   let byteRate=0,alignment=0,data=0,format=0;
   for(let p=12;p+8<=b.length;){const id=b.toString("ascii",p,p+4),size=b.readUInt32LE(p+4);if(p+8+size>b.length)throw new Error("Truncated WAV");
     if(id==="fmt "&&size>=16){format=b.readUInt16LE(p+8);byteRate=b.readUInt32LE(p+16);alignment=b.readUInt16LE(p+20);}
     if(id==="data")data+=size; p+=8+size+(size%2);
   }
   if(![1,3].includes(format)||!byteRate||!alignment||!data||data%alignment)throw new Error("Unsupported WAV format");
   return {extension:".wav",mime:"audio/wav",durationSeconds:data/byteRate};
 }
 if(b.toString("ascii",0,4)==="OggS"){
   let pos=0,rate=0,skip=0,granule=0,serial:number|undefined;
   while(pos+27<=b.length){
     if(b.toString("ascii",pos,pos+4)!=="OggS")throw new Error("Malformed OGG");
     const n=b[pos+26],tableEnd=pos+27+n;if(tableEnd>b.length)throw new Error("Truncated OGG");
     let size=0;for(let j=pos+27;j<tableEnd;j++)size+=b[j]; if(tableEnd+size>b.length)throw new Error("Truncated OGG");
     const payload=b.subarray(tableEnd,tableEnd+size),s=b.readUInt32LE(pos+14);
     if(serial===undefined)serial=s;
     if(serial!==s)throw new Error("Chained/multiplexed OGG is not supported");
     if(payload.toString("ascii",0,8)==="OpusHead"){rate=48000;skip=payload.readUInt16LE(10);}
     if(payload[0]===1&&payload.toString("ascii",1,7)==="vorbis"&&payload.length>=16)rate=payload.readUInt32LE(12);
     const g=b.readBigUInt64LE(pos+6);if(g!==0xffffffffffffffffn)granule=Math.max(granule,Number(g));
     pos=tableEnd+size;
   }
   if(!rate||granule<=skip)throw new Error("Unsupported OGG codec or duration");
   return {extension:".ogg",mime:"audio/ogg",durationSeconds:(granule-skip)/rate};
 }
 // MPEG layer III frame scanning, including an optional ID3v2 header.
 let p=0,seconds=0,frames=0;
 if(b.toString("ascii",0,3)==="ID3")p=10+((b[6]&127)<<21| (b[7]&127)<<14 | (b[8]&127)<<7 | b[9]&127);
 while(p+4<=b.length){
   const h=b.readUInt32BE(p);if((h>>>21)!==0x7ff){p++;continue;}
   const version=(h>>>19)&3,layer=(h>>>17)&3,index=(h>>>12)&15,sr=(h>>>10)&3,pad=(h>>>9)&1;
   if(version===1||layer!==1||index===0||index===15||sr===3){p++;continue;}
   const rates=[44100,48000,32000],rate=rates[sr]/(version===3?1:version===2?2:4);
   const bitrates=version===3?[0,32,40,48,56,64,80,96,112,128,160,192,224,256,320]:[0,8,16,24,32,40,48,56,64,80,96,112,128,144,160];
   const length=Math.floor((version===3?144:72)*bitrates[index]*1000/rate)+pad;
   if(p+length>b.length)break;
   seconds+=(version===3?1152:576)/rate;frames++;p+=length;
 }
 if(frames>=2)return {extension:".mp3",mime:"audio/mpeg",durationSeconds:seconds};
 throw new Error("Use a valid PCM WAV, Vorbis/Opus OGG, or MP3 file");
}
export function validateCaptureWav(b:Buffer):void {
 if(b.length>1024*1024||b.length<44||b.toString("ascii",0,4)!=="RIFF"||b.toString("ascii",8,12)!=="WAVE"||
 b.toString("ascii",12,16)!=="fmt "||b.readUInt32LE(16)!==16||b.readUInt16LE(20)!==1||b.readUInt16LE(22)!==1||
 b.readUInt32LE(24)!==16000||b.readUInt16LE(34)!==16||b.toString("ascii",36,40)!=="data"||
 b.readUInt32LE(40)!==b.length-44||b.readUInt32LE(4)!==b.length-8||(b.length-44)%2)throw new Error("Expected complete mono PCM16/16-kHz WAV");
 if((b.length-44)/32000>10)throw new Error("Capture segment exceeds 10 seconds");
}
