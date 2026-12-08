import { ALL_MOODS, type Mood, type PlaybackTrack as Track, type LicenceMode } from "./schemas";
/** How many recently-played tracks to avoid repeating when a fresh option exists. */
export const RECENT_AVOID = 3;
export function eligibleTrack(t:Track,mode:LicenceMode="cc0-and-cc-by"):boolean {
 if("synthetic" in t)return t.synthetic && t.enabled && t.instrumental;
 return t.enabled && t.instrumental === true && t.verification.status === "approved" &&
 (t.licence==="CC0-1.0" || (mode==="cc0-and-cc-by" && ["CC-BY-3.0","CC-BY-4.0"].includes(t.licence))) &&
 !!t.verification.evidenceUrl && !!t.verification.reviewedAt && !!t.verification.reviewedBy;
}
export function selectTrack<T extends Track>(mood:Mood,intensity:number,tracks:readonly T[],current:string|null,recent:string[]=[],next=false,mode:LicenceMode="cc0-and-cc-by"):T|null {
 const eligible=tracks.filter(t=>eligibleTrack(t,mode)&&t.moods.includes(mood));
 if (!next && current) {const t=eligible.find(t=>t.id===current); if(t)return t;}
 const pool=next ? eligible.filter(t=>t.id!==current) : eligible;
 const fresh=pool.filter(t=>!recent.slice(-RECENT_AVOID).includes(t.id));
 // Order by intensity fit, then prefer specialists (fewer moods = more focused
 // match) before the stable ID tie-break, so equal-intensity choices feel curated.
 return [...(fresh.length?fresh:pool)].sort((a,b)=>
  Math.abs(a.intensity-intensity)-Math.abs(b.intensity-intensity)||
  a.moods.length-b.moods.length||
  a.id.localeCompare(b.id))[0]??null;
}
export function selectCandidates(mood:Mood,tracks:Track[],current:string|null,recent:string[]=[]):string[] {
 const result=tracks.filter(t=>eligibleTrack(t)&&t.moods.includes(mood)&&!recent.slice(-RECENT_AVOID).includes(t.id));
 return result.sort((a,b)=>Math.abs(a.intensity-0.3)-Math.abs(b.intensity-0.3)||a.id.localeCompare(b.id)).map(t=>t.id);
}
export function buildShortlist<T extends Track>(mood:Mood,tracks:readonly T[],current:string|null,max=5):T[] {
 const pool=tracks.filter(t=>eligibleTrack(t)&&t.moods.includes(mood)).sort((a,b)=>a.intensity-b.intensity||a.id.localeCompare(b.id));
 const picks:T[]=[];
 const playing=pool.find(t=>t.id===current); if(playing)picks.push(playing);
 for(const t of [pool[0],pool.at(-1)])if(t&&!picks.includes(t)&&picks.length<max)picks.push(t);
 for(let i=0;i<Math.min(max,pool.length);i++) {
   const t=pool[Math.round(i*(pool.length-1)/Math.max(1,Math.min(max,pool.length)-1))];
   if(!picks.includes(t)&&picks.length<max)picks.push(t);
 }
 return picks;
}
export function buildBalancedShortlist<T extends Track>(tracks:readonly T[],current:string|null,max=5):T[] {
 const map=new Map<string,T>(); for(const mood of ALL_MOODS)for(const t of buildShortlist(mood,tracks,current,max))map.set(t.id,t);
 return [...map.values()].slice(0,35);
}
