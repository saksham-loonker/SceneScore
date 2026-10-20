import fs from "fs";
import path from "path";
import {createHash,randomUUID} from "crypto";
import {CatalogueManifestSchema,TrackSchema,ALL_MOODS,eligibleTrack,type Track,type CatalogueManifest,type LicenceMode} from "@scenescore/shared";
import {config,type ServerConfig} from "../config";
import {inspectAudio} from "./audioMetadata";
const hash=(b:Buffer|string)=>createHash("sha256").update(b).digest("hex");
export class CatalogueStore {
 private checked=new Map<string,{fingerprint:string;valid:boolean}>();
 creditsWarning:string|null=null;
 constructor(readonly manifestPath:string,readonly licenceMode:LicenceMode="cc0-only") {}
 get audioDir(){return path.join(path.dirname(this.manifestPath),"audio");}
 load():CatalogueManifest {
   if(!fs.existsSync(this.manifestPath))return {schemaVersion:1,tracks:[]};
   return CatalogueManifestSchema.parse(JSON.parse(fs.readFileSync(this.manifestPath,"utf8")));
 }
 get version(){return hash(fs.existsSync(this.manifestPath)?fs.readFileSync(this.manifestPath):"empty");}
 resolve(t:Track):string {
   const base=fs.realpathSync(this.audioDir),resolved=fs.realpathSync(path.resolve(this.audioDir,t.relativeAudioPath));
   if(!resolved.startsWith(base+path.sep)||!fs.statSync(resolved).isFile())throw new Error("Unsafe audio path");
   return resolved;
 }
 isEligible(t:Track,useMetadataCache=false):boolean {
   if(!eligibleTrack(t,this.licenceMode))return false;
   try {
     const file=this.resolve(t),stat=fs.statSync(file),fingerprint=[stat.size,stat.mtimeMs,t.sha256].join(":");
     const cache=this.checked.get(file);if(useMetadataCache&&cache?.fingerprint===fingerprint)return cache.valid;
     const b=fs.readFileSync(file),meta=inspectAudio(b);
     const valid=hash(b)===t.sha256&&Math.abs(meta.durationSeconds-t.durationSeconds)<0.25;
     this.checked.set(file,{fingerprint,valid});return valid;
   }catch{return false;}
 }
 // Cached browsing is an optimization; playback and explicit verification always rehash.
 eligible(){return this.load().tracks.filter(t=>this.isEligible(t,true));}
 metadata(){return this.load().tracks.map(t=>({...t,eligible:this.isEligible(t,true)}));}
 stats(){
   const tracks=this.load().tracks,eligible=this.eligible();
   return {total:tracks.length,pending:tracks.filter(t=>t.verification.status==="pending").length,
     eligible:eligible.length,cc0:eligible.filter(t=>t.licence==="CC0-1.0").length,ccBy:eligible.filter(t=>t.licence!=="CC0-1.0").length,
     licenceMode:this.licenceMode,creditsWarning:this.creditsWarning,coverage:Object.fromEntries(ALL_MOODS.map(m=>[m,eligible.filter(t=>t.moods.includes(m)).length]))};
 }
 private save(man:CatalogueManifest){
   CatalogueManifestSchema.parse(man);
   fs.mkdirSync(path.dirname(this.manifestPath),{recursive:true});
   const tmp=this.manifestPath+"."+randomUUID()+".tmp";
   try {fs.writeFileSync(tmp,JSON.stringify(man,null,2)+"\n",{flag:"wx"});fs.renameSync(tmp,this.manifestPath);}
   finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
   this.checked.clear();
   const credits=man.tracks.filter(t=>t.verification.status==="approved").map(t=>`- ${t.title} ? ${t.creator}. ${t.attribution}\n  Source: ${t.sourceUrl}\n  Licence: ${t.licenceUrl}\n  Changes: ${t.modifications.join(", ")||"None"}`);
   // Credits are derived from the committed manifest. A report failure must never roll back audio files after the manifest commit.
   try{
     fs.writeFileSync(path.join(path.dirname(this.manifestPath),"ATTRIBUTION.md"),"# Music attribution\n\nPlayback processing: looping, volume adjustment and crossfades.\n\n"+credits.join("\n\n")+"\n");
     this.creditsWarning=null;
   }catch{this.creditsWarning="Catalogue saved, but ATTRIBUTION.md could not be updated. Current credits remain visible in the app.";}
 }
 import(raw:unknown,assets:Map<string,Buffer>){
   if(!raw||typeof raw!=="object"||!Array.isArray((raw as any).tracks)||(raw as any).schemaVersion!==1)throw new Error("Expected schemaVersion 1 manifest");
   const rows=(raw as any).tracks as any[];if(!rows.length||rows.length>32)throw new Error("Import 1?32 tracks at a time");
   if(assets.size>32||[...assets.values()].reduce((n,b)=>n+b.length,0)>40*1024*1024)throw new Error("Import exceeds 32 files or 40 MB");
   const current=this.load(),staged:{track:Track;bytes:Buffer}[]=[];
   for(const row of rows){
     const bytes=assets.get(row.relativeAudioPath);if(!bytes)throw new Error("Missing audio file for "+String(row.id));
     const meta=inspectAudio(bytes),sha=hash(bytes);
     const track=TrackSchema.parse({...row,sha256:sha,durationSeconds:meta.durationSeconds,relativeAudioPath:sha+meta.extension,
       verification:{...row.verification,status:"pending",reviewedAt:null,reviewedBy:null}});
     staged.push({track,bytes});
   }
   const next=CatalogueManifestSchema.parse({schemaVersion:1,tracks:[...current.tracks,...staged.map(v=>v.track)]});
   fs.mkdirSync(this.audioDir,{recursive:true});
   const created:string[]=[];
   try{
     for(const {track,bytes} of staged){
       const target=path.join(this.audioDir,track.relativeAudioPath);
       if(!fs.existsSync(target)){fs.writeFileSync(target,bytes,{flag:"wx"});created.push(target);}
       else if(hash(fs.readFileSync(target))!==track.sha256)throw new Error("Existing audio hash mismatch");
     }
     this.save(next);
   }catch(err){for(const p of created)fs.unlinkSync(p);throw err;}
   return staged.map(v=>v.track);
 }
 review(id:string,review:{approved:boolean;reviewedBy:string;evidenceUrl:string;licenceNotice:string;confirmedInstrumental:boolean}){
   if(review.approved&&!review.confirmedInstrumental||!review.reviewedBy?.trim()||!review.licenceNotice?.trim())throw new Error("Confirm instrumental audio and provide reviewer/licence evidence");
   const man=this.load(),track=man.tracks.find(t=>t.id===id);if(!track)throw new Error("Unknown track");
   const candidate=TrackSchema.parse({...track,verification:{status:review.approved?"approved":"rejected",reviewedBy:review.reviewedBy,
     reviewedAt:new Date().toISOString(),evidenceUrl:review.evidenceUrl,licenceNotice:review.licenceNotice}});
   if(review.approved){
     const b=fs.readFileSync(this.resolve(candidate)),meta=inspectAudio(b);
     if(hash(b)!==candidate.sha256||Math.abs(meta.durationSeconds-candidate.durationSeconds)>0.25)throw new Error("Audio verification failed");
   }
   man.tracks[man.tracks.indexOf(track)]=candidate;this.save(man);return candidate;
 }
}
let singleton:CatalogueStore|undefined;
export function getStore(){const c=config();return singleton??=new CatalogueStore(c.catalogueManifest,c.catalogueLicenceMode);}
export const getCatalogueTracks=()=>getStore().eligible();
export const loadCatalogue=()=>getStore().load();
export const getAllTracks=()=>getStore().load().tracks;
export const isEligible=(t:Track)=>getStore().isEligible(t);
export const getEligibleTracks=()=>getStore().eligible();
export const getCatalogueStats=()=>getStore().stats();
export const getSafeTrackMetadata=()=>getStore().metadata();
