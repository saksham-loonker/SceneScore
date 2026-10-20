import type { Mood } from "./schemas";
export type { Mood, MusicRecommendation, Track } from "./schemas";
export type SessionMode = "demo" | "live";
export type SessionStatus = "starting" | "ready" | "running" | "closed";
export type ManualOverride = Mood | "auto";
export interface DecisionRecord {
 timeMs:number; proposedMood:Mood; confidence:number; explanation:string; applied:boolean; held:boolean; rejected:boolean; reason:string;
}
export interface TranscriptSegment { revision:number; text:string; startMs:number; endMs:number; }
export interface PlaybackCommand {
 id:string; trackId:string; mood:Mood; intensity:number; controlRevision:number; playbackRevision:number; createdAt:number; reason:string;
}
export interface SessionState {
 generation:string; mode:SessionMode; status:SessionStatus; manualMood:ManualOverride;
 currentMood:Mood; currentIntensity:number; currentTrackId:string|null; trackStartMs:number;
 playbackRevision:number; controlRevision:number; transcriptRevision:number; lastSubmittedRevision:number;
 lastObservationRevision:number; pendingMood:Mood|null; pendingConfidence:number; confirmationCount:number; lastConfirmMs:number;
 decisions:DecisionRecord[]; transcriptWindow:TranscriptSegment[]; stopped:boolean; catalogueVersion:string;
 pendingPlayback:PlaybackCommand|null; transitionUntil:number; recentTrackIds:string[];
}
export interface AppConfig {
 moodIntervalMs:number; transcriptWindowMs:number; transcriptMaxChars:number; confidenceThreshold:number;
 confirmationsRequired:number; confirmationMaxGapMs:number; recommendationMaxAgeMs:number;
 minTrackDurationMs:number; crossfadeMs:number; defaultVolume:number;
}
export const DEFAULT_APP_CONFIG: AppConfig = {
 moodIntervalMs:15000,transcriptWindowMs:120000,transcriptMaxChars:8000,confidenceThreshold:0.8,
 confirmationsRequired:2,confirmationMaxGapMs:35000,recommendationMaxAgeMs:40000,
 minTrackDurationMs:45000,crossfadeMs:5000,defaultVolume:0.08,
};
export function createSessionState(generation:string,mode:SessionMode,now:number):SessionState {
 return {generation,mode,status:"starting",manualMood:"auto",currentMood:"neutral",currentIntensity:0.3,
 currentTrackId:null,trackStartMs:now,playbackRevision:0,controlRevision:0,transcriptRevision:0,
 lastSubmittedRevision:0,lastObservationRevision:0,pendingMood:null,pendingConfidence:0,confirmationCount:0,lastConfirmMs:0,
 decisions:[],transcriptWindow:[],stopped:false,catalogueVersion:"",pendingPlayback:null,transitionUntil:0,recentTrackIds:[]};
}
