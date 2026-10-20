import {useState} from "react";
import {ALL_MOODS,type PlaybackTrack,type Mood} from "@scenescore/shared";
import {useSceneSession} from "./hooks/useSceneSession";
function Credit({track}:{track:PlaybackTrack}){
 if("synthetic" in track)return <p className="muted">Original procedural demo audio. This is not part of the licensed music library.</p>;
 return <div className="credit"><p>{track.attribution}</p><p><a href={track.sourceUrl} target="_blank" rel="noreferrer">Recording source</a>
 {" | "}<a href={track.licenceUrl} target="_blank" rel="noreferrer">{track.licence}</a>
 {" | "}Changes: {track.modifications.join(", ")||"None"}</p></div>;
}
export default function App(){
 const {controller,info}=useSceneSession();
 const [manifest,setManifest]=useState<File|null>(null),[audio,setAudio]=useState<File[]>([]),[importStatus,setImportStatus]=useState("");
 const [busy,setBusy]=useState(false),[reviewer,setReviewer]=useState("");
 const running=info.status==="running",starting=info.status==="starting",active=running||starting;
 const pool=info.mode==="demo"&&info.syntheticEnabled?info.demoTracks:info.tracks.filter(t=>t.eligible);
 const current=pool.find(t=>t.id===info.runtime.currentTrackId);
 const alternatives=pool.filter(t=>t.id!==current?.id&&t.moods.includes(info.runtime.currentMood));
 const pending=info.tracks.filter(t=>t.verification.status==="pending");
 async function importMusic(){
   if(!manifest||!audio.length||!info.config)return;setBusy(true);setImportStatus("");
   try{
     const body=new FormData();body.append("manifest",manifest);for(const file of audio)body.append("audio",file);
     const response=await fetch("/api/catalogue/import",{method:"POST",headers:{"X-SceneScore-Token":info.config.writeToken},body});
     const data=await response.json();if(!response.ok)throw new Error(data.error);await controller.init();setImportStatus(data.message);
   }catch(err){setImportStatus((err as Error).message);}finally{setBusy(false);}
 }
 async function review(event:React.FormEvent<HTMLFormElement>,id:string){
   event.preventDefault();if(!info.config)return;const form=new FormData(event.currentTarget);setBusy(true);
   try{
     const response=await fetch("/api/catalogue/"+encodeURIComponent(id)+"/review",{method:"POST",
       headers:{"Content-Type":"application/json","X-SceneScore-Token":info.config.writeToken},
       body:JSON.stringify({approved:true,reviewedBy:reviewer,evidenceUrl:form.get("evidence"),licenceNotice:form.get("notice"),confirmedInstrumental:form.get("instrumental")==="on"})});
     const data=await response.json();if(!response.ok)throw new Error(data.error);await controller.init();setImportStatus(data.warning||"Review saved. Eligible music is now available.");
   }catch(err){setImportStatus((err as Error).message);}finally{setBusy(false);}
 }
 return <main className="container">
   <header className="masthead"><a className="brand" href="/" aria-label="SceneScore home"><span className="brand-icon" aria-hidden="true">S</span>SceneScore</a>
     <div className="mode-switch" aria-label="Session mode">{(["demo","live"] as const).map(mode=>
       <button key={mode} aria-pressed={info.mode===mode} onClick={()=>controller.selectMode(mode)}>{mode==="demo"?"Demo":"Live"}</button>)}</div></header>
   <section className="intro"><p className="eyebrow">A SCORE FOR THE MOMENT</p><h1>Let the conversation<br/><em>set the scene.</em></h1>
     <p className="subtitle">A quiet instrumental soundtrack that follows the tone, and gives each moment room to breathe.</p>
     <p className="mode-note">{info.mode==="demo"?"Demo: simulated conversation and mocked mood decisions. No microphone or external AI calls.":"Live: speech recognition through the configured service, with transcript text sent for mood analysis."}</p></section>
   <section className="transport card" aria-label="Session controls">
     <div className="transport-buttons"><button className="primary" aria-label="Start" onClick={()=>void controller.start()} disabled={active}>{starting?"Starting...":"Start"}</button>
       <button className="secondary" aria-label="Stop" onClick={()=>controller.stop()} disabled={!active}>Stop</button></div>
     <div className="mic-status" aria-live="polite"><span className={"status-dot "+(info.microphone==="listening"?"active":"")}/>
       <span>Microphone: <strong>{info.mode==="demo"?"Off (simulated)":info.microphone}</strong><small>{info.transcription}</small></span></div>
     <span className="session-state">{info.status}</span>
   </section>
   {info.error&&<div className="error" role="alert">{info.error} {running&&<button className="text-button" onClick={()=>void controller.resume()}>Resume audio</button>}</div>}
   <section className="soundtrack card" aria-label="Current soundtrack">
     <div><p className="eyebrow">CURRENT MOOD <span className="badge">{info.runtime.manualMood==="auto"?"Auto":"Manual: "+info.runtime.manualMood}</span></p>
       <h2 data-testid="current-mood">{info.runtime.currentMood}</h2>
       <p className="track-title" data-testid="current-track">{current?.title||"No track playing"}</p>
       {current&&<p className="muted">by {current.creator}</p>}
       <p className="muted" aria-live="polite">{info.loadingTrack?"Loading "+info.loadingTrack.title:info.fading?"Crossfading over 5 seconds":current?"Looping quietly":"Import music, or try synthetic audio in Demo."}</p>
     </div><div className={"record "+(current&&running?"spinning":"")} aria-hidden="true"><div><span>SCENE<br/>SCORE</span></div></div>
     <div className="notice" role="status">{info.notice}{info.lag&&" Transcription is catching up; stale audio is dropped."}</div>
   </section>
   <div className="two-column">
     <section className="card controls" aria-label="Music controls"><h3>Make it yours</h3>
       <div className="volume-label"><label htmlFor="volume">Music volume</label><output htmlFor="volume">{Math.round(info.volume*100)}%</output></div>
       <input id="volume" type="range" min="0" max="100" value={Math.round(info.volume*100)} onChange={e=>controller.setVolume(Number(e.target.value)/100)}/>
       <button className="secondary wide" aria-pressed={info.muted} onClick={()=>controller.toggleMute()}>{info.muted?"Unmute music":"Mute music only"}</button>
       <p className="muted" aria-live="polite">{info.muted?(info.microphone==="listening"?"Music muted; microphone still listening.":"Music muted."):"Playback starts at a quiet volume."}</p>
       <label htmlFor="manual-mood">Mood direction</label><select id="manual-mood" value={info.runtime.manualMood} disabled={!running}
         onChange={e=>e.target.value==="auto"?controller.control("auto"):controller.control("manual",e.target.value as Mood)}>
         <option value="auto">Auto: follow the conversation</option>{ALL_MOODS.map(m=><option key={m} value={m}>{m[0].toUpperCase()+m.slice(1)}</option>)}</select>
       <button className="secondary wide" disabled={!running||!alternatives.length} onClick={()=>controller.control("next")}>Next track</button>
       <p className="muted">Auto changes need two confident observations and at least 45 seconds on a track. Manual changes use the same gentle fade.</p>
     </section>
     <section className="card" aria-label="Recent music decisions"><h3>Behind the score</h3><p className="muted">The last 10 music decisions, with a reason for each.</p>
       {!info.runtime.decisions.length?<div className="empty-decisions">Listening for the bigger picture.<small>{info.mode==="demo"?"The first simulated observation appears after 15 seconds.":"New speech is considered about every 15 seconds."}</small></div>:
       <ol className="decisions" aria-live="polite">{info.runtime.decisions.slice().reverse().map((d,i)=><li key={d.timeMs+"-"+i}>
         <div><strong>{d.proposedMood}</strong><span>{Math.round(d.confidence*100)}% | {d.applied?"Applied":d.held?"Held":d.rejected?"Kept current":"Waiting"}</span></div>
         <p>{d.explanation}</p><small>{d.reason}</small></li>)}</ol>}
     </section>
   </div>
   <section className="card" aria-label="Attribution"><h3>Music & credits</h3>
     {current?<><strong>{current.title}</strong><Credit track={current}/></>:<p className="muted">Credits appear here when a track plays.</p>}
     {info.outgoingTrack&&<div><strong>Fading out: {info.outgoingTrack.title}</strong><Credit track={info.outgoingTrack}/></div>}
     <details><summary>All installed music credits</summary>{info.tracks.filter(t=>t.verification.status==="approved").map(t=><article key={t.id}><strong>{t.title}</strong><Credit track={t}/></article>)}</details>
   </section>
   <section className="card library" aria-label="Library and imports"><h3>Your local library</h3>
     <p>{info.tracks.filter(t=>t.eligible).length} eligible recordings | {pending.length} awaiting review | {info.tracks.filter(t=>t.eligible&&t.licence==="CC0-1.0").length} CC0 | {info.tracks.filter(t=>t.eligible&&t.licence!=="CC0-1.0").length} CC BY</p>
     <p className="muted coverage">{ALL_MOODS.map(m=><span key={m}>{m}: {info.tracks.filter(t=>t.eligible&&t.moods.includes(m)).length}</span>)}</p>
     {!info.tracks.length&&<p>Your library is empty. Import instrumental CC0 or CC BY music with its JSON manifest and licence evidence.</p>}
     {info.mode==="demo"&&<label className="checkbox"><input type="checkbox" checked={info.syntheticEnabled} disabled={active}
       onChange={e=>controller.enableSynthetic(e.target.checked)}/>Enable synthetic demo audio</label>}
     {info.syntheticEnabled&&info.mode==="demo"&&<p className="muted">Synthetic demo audio: original procedural pads, separate from the licensed library. Change this option while stopped.</p>}
     <details><summary>Import local audio and a manifest</summary>
       <p className="muted">WAV, MP3 or OGG; up to 32 files and 40 MB per import. Files stay on this computer. Every import starts pending review.</p>
       <p><a href="/catalogue-template.json" download>Download a manifest template</a> | <a href="https://opengameart.org/content/orchestral-and-world-music-pack" target="_blank" rel="noreferrer">CC0 source to review</a></p>
       <label>JSON manifest<input type="file" accept=".json,application/json" onChange={e=>setManifest(e.target.files?.[0]??null)}/></label>
       <label>Matching audio files<input type="file" multiple accept=".wav,.mp3,.ogg" onChange={e=>setAudio(Array.from(e.target.files??[]))}/></label>
       <button disabled={busy||!manifest||!audio.length} onClick={()=>void importMusic()}>Import for review</button>
     </details>
     {pending.length>0&&<div><label>Reviewer name<input value={reviewer} onChange={e=>setReviewer(e.target.value)} maxLength={100}/></label>
       {pending.map(t=><details key={t.id}><summary>Review: {t.title}</summary><Credit track={t}/>
         <form onSubmit={e=>void review(e,t.id)}>
           <label>Recording licence evidence URL<input name="evidence" type="url" defaultValue={t.verification.evidenceUrl} required/></label>
           <label>Relevant licence notice<textarea name="notice" defaultValue={t.verification.licenceNotice} required maxLength={4000}/></label>
           <label className="checkbox"><input name="instrumental" type="checkbox" required/>I checked the recording's rights and that the audio is instrumental.</label>
           <button disabled={busy||!reviewer.trim()}>Approve reviewed recording</button>
         </form></details>)}</div>}
     {importStatus&&<p role="status">{importStatus}</p>}
   </section>
   <footer className="privacy"><h3>Know what leaves your computer</h3>
     <p><strong>Speech recognition: </strong>{info.config?.audioRecipient||"Local Whisper Tiny by default"}.
       {info.config?.localAudio!==false?" Microphone audio stays on this computer.":" Microphone audio is sent to the configured remote transcription service."}</p>
     <p><strong>Live mood analysis: </strong>recent transcript text goes to OpenRouter and its configured model provider. Audio and transcripts are not saved by SceneScore.</p>
     {info.config?.freeModelWarning&&<p>The selected free model logs requests for security and NVIDIA product improvement. Use only non-sensitive trial conversations with this endpoint.</p>}
     <p><a href={info.config?.privacyLinks.mood||"https://openrouter.ai/privacy"} target="_blank" rel="noreferrer">Provider privacy</a> | <a href={info.config?.privacyLinks.model||"https://openrouter.ai/models"} target="_blank" rel="noreferrer">Configured model and terms</a></p>
     <p className="headphones">Use headphones to reduce soundtrack pickup by the microphone.</p>
   </footer>
 </main>;
}
