import { MusicRecommendationSchema, type PlaybackTrack as Track, type MusicRecommendation } from "./schemas";
import { eligibleTrack, selectTrack } from "./selection";
import { DEFAULT_APP_CONFIG, type SessionState, type AppConfig, type PlaybackCommand } from "./types";
export const clearStreak = {pendingMood:null, pendingConfidence:0, confirmationCount:0, lastConfirmMs:0} as const;
export interface PolicyInput {
 state:SessionState; recommendation:MusicRecommendation; nowMs:number; catalogTracks:Track[];
 shortList:string[]; config?:AppConfig; observationRevision:number; requestedAt:number;
}
export interface PolicyOutput {newState:Partial<SessionState>;applied:boolean;held:boolean;rejected:boolean;reason:string;trackIdToPlay:string|null;}
export function reduceDecision(input:PolicyInput):PolicyOutput {
 const {state:s,nowMs:now,catalogTracks:tracks,shortList,observationRevision:rev}=input;
 const c=input.config??DEFAULT_APP_CONFIG;
 const result=(reason:string,patch:Partial<SessionState>={},rejected=false,held=false,trackIdToPlay:string|null=null):PolicyOutput=>
 ({newState:patch,applied:false,held,rejected,reason,trackIdToPlay});
 if(s.stopped||s.status==="closed")return result("Session stopped",{},true);
 if(s.manualMood!=="auto")return result("Manual override active",{},false);
 if(rev<=s.lastObservationRevision)return result("Duplicate observation",{},true);
 const patch:Partial<SessionState>={lastObservationRevision:rev};
 if(now-input.requestedAt>c.recommendationMaxAgeMs||input.requestedAt>now)return result("Stale recommendation",{...patch,...clearStreak},true);
 const parsed=MusicRecommendationSchema.safeParse(input.recommendation);
 if(!parsed.success)return result("Invalid recommendation",{...patch,...clearStreak},true);
 const r=parsed.data;
 if(r.trackId!==null&&!tracks.some(t=>t.id===r.trackId&&shortList.includes(t.id)&&eligibleTrack(t)&&t.moods.includes(r.mood)))
   return result("Track is not an eligible offered mood match",{...patch,...clearStreak},true);
 if(r.confidence<c.confidenceThreshold)return result("Ambiguous tone; keeping current track",{...patch,...clearStreak},true);
 if(r.mood===s.currentMood)return result("Same mood; keeping current track",{...patch,...clearStreak});
 const count=s.pendingMood===r.mood&&now-s.lastConfirmMs<=c.confirmationMaxGapMs?s.confirmationCount+1:1;
 Object.assign(patch,{pendingMood:r.mood,pendingConfidence:r.confidence,confirmationCount:count,lastConfirmMs:now});
 if(count<c.confirmationsRequired)return result(`Waiting for another confident ${r.mood} recommendation`,patch);
 if(s.pendingPlayback||now<s.transitionUntil)return result("A transition is already in progress",patch,false,true);
 if(s.currentTrackId && now-s.trackStartMs<c.minTrackDurationMs)return result("Confirmed; holding until 45-second minimum dwell",patch,false,true);
 const track=r.trackId?tracks.find(t=>t.id===r.trackId)!:selectTrack(r.mood,r.intensity,tracks,null,s.recentTrackIds);
 if(!track)return result(`No eligible track for ${r.mood}; keeping current track`,{...patch,...clearStreak},true);
 return result(`Confirmed ${r.mood}; waiting for playback`,{...patch,...clearStreak},false,true,track.id);
}
export function makePlaybackCommand(s:SessionState,t:Track,mood:Track["moods"][number],intensity:number,now:number,reason:string,id:string):PlaybackCommand {
 return {id,trackId:t.id,mood,intensity,createdAt:now,reason,controlRevision:s.controlRevision,playbackRevision:s.playbackRevision};
}
export function acknowledgePlayback(s:SessionState,id:string,trackId:string,success:boolean,now:number,config:AppConfig=DEFAULT_APP_CONFIG):Partial<SessionState> {
 const cmd=s.pendingPlayback;
 if(s.stopped||!cmd||cmd.id!==id||cmd.trackId!==trackId||cmd.controlRevision!==s.controlRevision||cmd.playbackRevision!==s.playbackRevision)
   throw new Error("Stale or invalid playback acknowledgement");
 if(!success)return {pendingPlayback:null,...clearStreak};
 const fading=s.currentTrackId!==null;
 return {currentMood:cmd.mood,currentIntensity:cmd.intensity,currentTrackId:cmd.trackId,trackStartMs:now,
 playbackRevision:s.playbackRevision+1,pendingPlayback:null,transitionUntil:fading?now+config.crossfadeMs:now,
 recentTrackIds:[...s.recentTrackIds,cmd.trackId].slice(-3),status:"running",...clearStreak};
}
export function requireMinConfig(c:AppConfig) {
 for(const key of Object.keys(DEFAULT_APP_CONFIG) as (keyof AppConfig)[])if(!Number.isFinite(c[key]))throw new Error("Non-finite configuration");
 if(!Number.isInteger(c.confirmationsRequired)||c.confirmationsRequired<2||c.minTrackDurationMs<45000||c.crossfadeMs!==5000||
 c.confidenceThreshold<0.8||c.confidenceThreshold>1||c.moodIntervalMs<15000)throw new Error("Invalid stability configuration");
}
