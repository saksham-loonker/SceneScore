export class ProviderError extends Error {
 constructor(message:string,readonly retryAfterMs=15000,readonly status=502){super(message);}
}
export async function readJson(response:Response,limit=65536):Promise<any>{
 if(!response.body)throw new ProviderError("Provider returned an empty body");
 const reader=response.body.getReader();const chunks:Uint8Array[]=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;
 if(size>limit){await reader.cancel();throw new ProviderError("Provider response exceeds limit");}chunks.push(value);}}
 finally{reader.releaseLock();}
 return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
export function retryAfter(response:Response){
 const raw=response.headers.get("retry-after");if(!raw)return 15000;
 const seconds=Number(raw),delay=Number.isFinite(seconds)?seconds*1000:Date.parse(raw)-Date.now();
 return Number.isFinite(delay)?Math.min(300000,Math.max(15000,delay)):15000;
}
