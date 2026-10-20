export interface SttResult {text:string;language?:string;quality?:{noSpeechProb?:number;avgLogProb?:number;languageProb?:number};}
export interface SttStatus {ready:boolean;loading:boolean;error:string|null;}
export abstract class SttAdapter {
 abstract start():Promise<void>;
 abstract stop():Promise<void>;
 abstract status():SttStatus;
 abstract transcribeAudio(wavBase64:string,sessionId:string,segmentId:string,lang?:string,signal?:AbortSignal):Promise<SttResult>;
}
