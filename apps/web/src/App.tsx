import {useEffect, useRef, useState} from "react";
import type React from "react";
import {ALL_MOODS, type PlaybackTrack, type Mood} from "@scenescore/shared";
import {useSceneSession} from "./hooks/useSceneSession";

/* ── Ambient background: slow drifting waveform field ── */
function Background() {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    let w = 0;
    let h = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);
    const draw = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      const time = reduce ? 0 : t * 0.0004;
      const lines = 3;
      for (let l = 0; l < lines; l++) {
        ctx.beginPath();
        const amp = h * (0.06 + l * 0.03);
        const yBase = h * (0.4 + l * 0.12);
        for (let x = 0; x <= w; x += 24) {
          const y = yBase + Math.sin(x * 0.004 + time * (1 + l * 0.4)) * amp * Math.sin(x * 0.0016 + time);
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = `rgba(0, 240, 255, ${0.05 - l * 0.012})`;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      if (!reduce) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, []);
  return <canvas id="bgCanvas" ref={ref} aria-hidden="true" />;
}

/* ── Custom cursor (fine pointers only) ── */
function Cursor() {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!window.matchMedia("(pointer: fine)").matches) return;
    const el = ref.current;
    if (!el) return;
    document.body.classList.add("has-cursor");
    let raf = 0;
    let x = 0;
    let y = 0;
    const move = (e: MouseEvent) => {
      x = e.clientX;
      y = e.clientY;
      el.classList.add("is-visible");
      el.style.setProperty("--cx", x + "px");
      el.style.setProperty("--cy", y + "px");
      const target = e.target as HTMLElement | null;
      el.classList.toggle("is-hovering", !!target?.closest("a,button,input,select,textarea,summary,label"));
    };
    const down = () => el.classList.add("is-down");
    const up = () => el.classList.remove("is-down");
    const leave = () => el.classList.remove("is-visible");
    const loop = () => {
      const ring = el.querySelector<HTMLElement>(".cursor-ring");
      const dot = el.querySelector<HTMLElement>(".cursor-dot");
      if (ring) ring.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      if (dot) dot.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    window.addEventListener("mousemove", move);
    window.addEventListener("mousedown", down);
    window.addEventListener("mouseup", up);
    document.addEventListener("mouseleave", leave);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mousedown", down);
      window.removeEventListener("mouseup", up);
      document.removeEventListener("mouseleave", leave);
      document.body.classList.remove("has-cursor");
    };
  }, []);
  return (
    <div className="cursor" ref={ref} aria-hidden="true">
      <div className="cursor-dot" />
      <div className="cursor-ring" />
    </div>
  );
}

function useUtcClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return now.toISOString().slice(11, 19) + " UTC";
}

function Credit({track}: {track: PlaybackTrack}) {
  if ("synthetic" in track)
    return <p className="muted">Original procedural demo audio. This is not part of the licensed music library.</p>;
  return (
    <div className="credit">
      <p>{track.attribution}</p>
      <p>
        <a href={track.sourceUrl} target="_blank" rel="noreferrer">Recording source</a>
        {" | "}
        <a href={track.licenceUrl} target="_blank" rel="noreferrer">{track.licence}</a>
        {" | "}Changes: {track.modifications.join(", ") || "None"}
      </p>
    </div>
  );
}

function Mark() {
  return (
    <svg className="logo-glyph" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 2 L22 20 H2 Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M12 2 L12 20" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

export default function App() {
  const {controller, info} = useSceneSession();
  const clock = useUtcClock();
  const [scrolled, setScrolled] = useState(false);
  const [showWelcome, setShowWelcome] = useState(() => {
    try {
      return localStorage.getItem("scenescore:onboarded") !== "1";
    } catch {
      return true;
    }
  });
  const [manifest, setManifest] = useState<File | null>(null);
  const [audio, setAudio] = useState<File[]>([]);
  const [importStatus, setImportStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [reviewer, setReviewer] = useState("");

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, {passive: true});
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const dismissWelcome = () => {
    setShowWelcome(false);
    try {
      localStorage.setItem("scenescore:onboarded", "1");
    } catch {
      /* ignore */
    }
  };

  const running = info.status === "running";
  const starting = info.status === "starting";
  const active = running || starting;
  const pool = info.mode === "demo" && info.syntheticEnabled ? info.demoTracks : info.tracks.filter(t => t.eligible);
  const current = pool.find(t => t.id === info.runtime.currentTrackId);
  const alternatives = pool.filter(t => t.id !== current?.id && t.moods.includes(info.runtime.currentMood));
  const pending = info.tracks.filter(t => t.verification.status === "pending");

  async function importMusic() {
    if (!manifest || !audio.length || !info.config) return;
    setBusy(true);
    setImportStatus("");
    try {
      const body = new FormData();
      body.append("manifest", manifest);
      for (const file of audio) body.append("audio", file);
      const response = await fetch("/api/catalogue/import", {
        method: "POST",
        headers: {"X-SceneScore-Token": info.config.writeToken},
        body,
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      await controller.init();
      setImportStatus(data.message);
    } catch (err) {
      setImportStatus((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function review(event: React.FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    if (!info.config) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      const response = await fetch("/api/catalogue/" + encodeURIComponent(id) + "/review", {
        method: "POST",
        headers: {"Content-Type": "application/json", "X-SceneScore-Token": info.config.writeToken},
        body: JSON.stringify({
          approved: true,
          reviewedBy: reviewer,
          evidenceUrl: form.get("evidence"),
          licenceNotice: form.get("notice"),
          confirmedInstrumental: form.get("instrumental") === "on",
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      await controller.init();
      setImportStatus(data.warning || "Review saved. Eligible music is now available.");
    } catch (err) {
      setImportStatus((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const scrollToStudio = () => document.getElementById("studio")?.scrollIntoView({behavior: "smooth", block: "start"});

  return (
    <>
      <Background />
      <div className="grain" aria-hidden="true" />
      <div className="vignette" aria-hidden="true" />
      <Cursor />

      <header className={"site-head" + (scrolled ? " is-scrolled" : "")}>
        <a className="logo" href="#top" aria-label="SceneScore home">
          <Mark />
          SCENESCORE<sup>β</sup>
        </a>
        <div className="mode-switch" aria-label="Session mode">
          {(["demo", "live"] as const).map(mode => (
            <button key={mode} aria-pressed={info.mode === mode} onClick={() => controller.selectMode(mode)}>
              {mode === "demo" ? "Demo" : "Live"}
            </button>
          ))}
        </div>
        <div className="head-meta mono">
          <span id="clockUtc">{clock}</span>
          <span className="head-sep" />
          <span className="lvl">{running ? "ACTIVE" : starting ? "BOOT" : "IDLE"}</span>
        </div>
      </header>

      <main id="content">
        <section className="hero" id="top">
          <div className="hero-brand">
            <span className="hero-kicker mono">A SCORE FOR THE MOMENT</span>
            <h1 className="hero-title">
              Let the <em>conversation</em>
              <br /> set the scene
            </h1>
            <p className="hero-sub">
              A quiet instrumental soundtrack that follows the tone of the room, and gives each moment room to breathe.
              Speech stays on your computer; only recent transcript text is analysed for mood.
            </p>

            {showWelcome && (
              <div className="welcome" role="dialog" aria-label="Welcome to SceneScore">
                <span className="hero-kicker mono">FIRST RUN</span>
                <h2>Three steps to a score</h2>
                <div className="welcome-steps">
                  <div className="welcome-step"><span className="n mono">01</span><span className="t">Pick <strong>Demo</strong> to try it with simulated audio — no mic, no keys.</span></div>
                  <div className="welcome-step"><span className="n mono">02</span><span className="t">Enable synthetic demo audio, then press <strong>Start</strong>.</span></div>
                  <div className="welcome-step"><span className="n mono">03</span><span className="t">Go <strong>Live</strong> anytime with local Whisper + an OpenRouter key for real mood analysis.</span></div>
                </div>
                <div className="welcome-actions">
                  <button className="btn-primary mono" onClick={dismissWelcome}>ENTER THE STUDIO →</button>
                  <button className="btn-secondary mono" onClick={dismissWelcome}>SKIP</button>
                </div>
              </div>
            )}

            <div className="hero-actions">
              <button className="btn-primary mono" onClick={scrollToStudio}>OPEN THE CONSOLE ↓</button>
              <span className="mono dim" style={{fontSize: 10, letterSpacing: "0.2em"}}>
                {info.mode === "demo" ? "DEMO · SIMULATED" : "LIVE · LOCAL STT"}
              </span>
            </div>
          </div>
          <div className="scroll-cue mono" aria-hidden="true">
            SCROLL<span className="cue-line"><i /></span>
          </div>
        </section>

        <div className="wrap">
          <section className="section" id="studio">
            <div className="sec-head">
              <span className="sec-index mono">01</span>
              <h2 className="sec-title">Console</h2>
              <span className="sec-tag mono">SESSION CONTROL</span>
            </div>

            <section className="transport card" aria-label="Session controls">
              <div className="transport-buttons">
                <button className="btn-primary mono" aria-label="Start" onClick={() => void controller.start()} disabled={active}>
                  {starting ? "STARTING…" : "START"}
                </button>
                <button className="btn-secondary mono" aria-label="Stop" onClick={() => controller.stop()} disabled={!active}>
                  STOP
                </button>
              </div>
              <div className="mic-status" aria-live="polite">
                <span className={"status-dot " + (info.microphone === "listening" ? "active" : "")} />
                <span>
                  Microphone: <strong>{info.mode === "demo" ? "Off (simulated)" : info.microphone}</strong>
                  <small>{info.transcription}</small>
                </span>
              </div>
              <span className="session-state">{info.status}</span>
            </section>

            {info.error && (
              <div className="error" role="alert">
                {info.error}
                {running && <button className="text-button" onClick={() => void controller.resume()}>Resume audio</button>}
              </div>
            )}

            <section className="soundtrack card" aria-label="Current soundtrack">
              <div>
                <p className="eyebrow">
                  CURRENT MOOD <span className="badge">{info.runtime.manualMood === "auto" ? "AUTO" : "MANUAL: " + info.runtime.manualMood}</span>
                </p>
                <h2 data-testid="current-mood">{info.runtime.currentMood}</h2>
                <p className="track-title" data-testid="current-track">{current?.title || "No track playing"}</p>
                {current && <p className="muted">by {current.creator}</p>}
                <p className="muted" aria-live="polite">
                  {info.loadingTrack
                    ? "Loading " + info.loadingTrack.title
                    : info.fading
                      ? "Crossfading over 5 seconds"
                      : current
                        ? "Looping quietly"
                        : "Import music, or try synthetic audio in Demo."}
                </p>
              </div>
              <div className={"record " + (current && running ? "spinning" : "")} aria-hidden="true">
                <div><span>SCENE<br />SCORE</span></div>
              </div>
              <div className="notice" role="status">
                {info.notice}
                {info.lag && " Transcription is catching up; stale audio is dropped."}
              </div>
            </section>

            <div className="two-column">
              <section className="card controls" aria-label="Music controls">
                <h3>Make it yours</h3>
                <div className="volume-label">
                  <label htmlFor="volume">MUSIC VOLUME</label>
                  <output htmlFor="volume">{Math.round(info.volume * 100)}%</output>
                </div>
                <input id="volume" type="range" min="0" max="100" value={Math.round(info.volume * 100)} onChange={e => controller.setVolume(Number(e.target.value) / 100)} />
                <button className="btn-secondary wide mono" aria-pressed={info.muted} onClick={() => controller.toggleMute()}>
                  {info.muted ? "Unmute music" : "Mute music only"}
                </button>
                <p className="muted" aria-live="polite">
                  {info.muted
                    ? info.microphone === "listening"
                      ? "Music muted; microphone still listening."
                      : "Music muted."
                    : "Playback starts at a quiet volume."}
                </p>
                <label htmlFor="manual-mood">MOOD DIRECTION</label>
                <select id="manual-mood" value={info.runtime.manualMood} disabled={!running}
                  onChange={e => e.target.value === "auto" ? controller.control("auto") : controller.control("manual", e.target.value as Mood)}>
                  <option value="auto">Auto: follow the conversation</option>
                  {ALL_MOODS.map(m => <option key={m} value={m}>{m[0].toUpperCase() + m.slice(1)}</option>)}
                </select>
                <button className="btn-secondary wide mono" disabled={!running || !alternatives.length} onClick={() => controller.control("next")}>NEXT TRACK</button>
                <p className="muted">Auto changes need two confident observations and at least 45 seconds on a track. Manual changes use the same gentle fade.</p>
              </section>

              <section className="card" aria-label="Recent music decisions">
                <h3>Behind the score</h3>
                <p className="muted">The last 10 music decisions, with a reason for each.</p>
                {!info.runtime.decisions.length ? (
                  <div className="empty-decisions">
                    Listening for the bigger picture.
                    <small>{info.mode === "demo" ? "The first simulated observation appears after 15 seconds." : "New speech is considered about every 15 seconds."}</small>
                  </div>
                ) : (
                  <ol className="decisions" aria-live="polite">
                    {info.runtime.decisions.slice().reverse().map((d, i) => (
                      <li key={d.timeMs + "-" + i}>
                        <div>
                          <strong>{d.proposedMood}</strong>
                          <span className={d.applied ? "applied-flag" : d.held ? "held-flag" : d.rejected ? "rejected-flag" : ""}>
                            {Math.round(d.confidence * 100)}% | {d.applied ? "APPLIED" : d.held ? "HELD" : d.rejected ? "KEPT CURRENT" : "WAITING"}
                          </span>
                        </div>
                        <p>{d.explanation}</p>
                        <small>{d.reason}</small>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </div>

            <section className="card" aria-label="Attribution">
              <h3>Music &amp; credits</h3>
              {current ? (
                <>
                  <strong>{current.title}</strong>
                  <Credit track={current} />
                </>
              ) : (
                <p className="muted">Credits appear here when a track plays.</p>
              )}
              {info.outgoingTrack && (
                <div><strong>Fading out: {info.outgoingTrack.title}</strong><Credit track={info.outgoingTrack} /></div>
              )}
              <details>
                <summary>All installed music credits</summary>
                {info.tracks.filter(t => t.verification.status === "approved").map(t => (
                  <article key={t.id}><strong>{t.title}</strong><Credit track={t} /></article>
                ))}
              </details>
            </section>

            <section className="card library" aria-label="Library and imports">
              <h3>Your local library</h3>
              <p>
                {info.tracks.filter(t => t.eligible).length} eligible recordings | {pending.length} awaiting review | {info.tracks.filter(t => t.eligible && t.licence === "CC0-1.0").length} CC0 | {info.tracks.filter(t => t.eligible && t.licence !== "CC0-1.0").length} CC BY
              </p>
              <p className="muted coverage">
                {ALL_MOODS.map(m => <span key={m}>{m}: {info.tracks.filter(t => t.eligible && t.moods.includes(m)).length}</span>)}
              </p>
              {!info.tracks.length && <p>Your library is empty. Import instrumental CC0 or CC BY music with its JSON manifest and licence evidence.</p>}
              {info.mode === "demo" && (
                <label className="checkbox">
                  <input type="checkbox" checked={info.syntheticEnabled} disabled={active} onChange={e => controller.enableSynthetic(e.target.checked)} />
                  Enable synthetic demo audio
                </label>
              )}
              {info.syntheticEnabled && info.mode === "demo" && (
                <p className="muted">Synthetic demo audio: original procedural pads, separate from the licensed library. Change this option while stopped.</p>
              )}
              <details>
                <summary>Import local audio and a manifest</summary>
                <p className="muted">WAV, MP3 or OGG; up to 32 files and 40 MB per import. Files stay on this computer. Every import starts pending review.</p>
                <p><a href="/catalogue-template.json" download>Download a manifest template</a> | <a href="https://opengameart.org/content/orchestral-and-world-music-pack" target="_blank" rel="noreferrer">CC0 source to review</a></p>
                <label>JSON manifest<input type="file" accept=".json,application/json" onChange={e => setManifest(e.target.files?.[0] ?? null)} /></label>
                <label>Matching audio files<input type="file" multiple accept=".wav,.mp3,.ogg" onChange={e => setAudio(Array.from(e.target.files ?? []))} /></label>
                <button className="btn-primary mono" disabled={busy || !manifest || !audio.length} onClick={() => void importMusic()}>IMPORT FOR REVIEW</button>
              </details>
              {pending.length > 0 && (
                <div>
                  <label>Reviewer name<input value={reviewer} onChange={e => setReviewer(e.target.value)} maxLength={100} /></label>
                  {pending.map(t => (
                    <details key={t.id}>
                      <summary>Review: {t.title}</summary>
                      <Credit track={t} />
                      <form onSubmit={e => void review(e, t.id)}>
                        <label>Recording licence evidence URL<input name="evidence" type="url" defaultValue={t.verification.evidenceUrl} required /></label>
                        <label>Relevant licence notice<textarea name="notice" defaultValue={t.verification.licenceNotice} required maxLength={4000} /></label>
                        <label className="checkbox"><input name="instrumental" type="checkbox" required />I checked the recording's rights and that the audio is instrumental.</label>
                        <button className="btn-primary mono" disabled={busy || !reviewer.trim()}>APPROVE REVIEWED RECORDING</button>
                      </form>
                    </details>
                  ))}
                </div>
              )}
              {importStatus && <p role="status">{importStatus}</p>}
            </section>

            <footer className="privacy">
              <h3>Know what leaves your computer</h3>
              <p>
                <strong>Speech recognition: </strong>{info.config?.audioRecipient || "Local Whisper Tiny by default"}.
                {info.config?.localAudio !== false ? " Microphone audio stays on this computer." : " Microphone audio is sent to the configured remote transcription service."}
              </p>
              <p><strong>Live mood analysis: </strong>recent transcript text goes to OpenRouter and its configured model provider. Audio and transcripts are not saved by SceneScore.</p>
              {info.config?.freeModelWarning && <p>The selected free model logs requests for security and product improvement. Use only non-sensitive trial conversations with this endpoint.</p>}
              <p>
                <a href={info.config?.privacyLinks.mood || "https://openrouter.ai/privacy"} target="_blank" rel="noreferrer">Provider privacy</a>
                {" | "}
                <a href={info.config?.privacyLinks.model || "https://openrouter.ai/models"} target="_blank" rel="noreferrer">Configured model and terms</a>
              </p>
              <p className="headphones">Use headphones to reduce soundtrack pickup by the microphone.</p>
            </footer>
          </section>
        </div>

        <div className="marquee" aria-hidden="true">
          <div className="marquee-track">
            <span>SCENESCORE — TONE INTO SOUND — LOCAL SPEECH — QUIET INSTRUMENTALS —&nbsp;</span>
            <span>SCENESCORE — TONE INTO SOUND — LOCAL SPEECH — QUIET INSTRUMENTALS —&nbsp;</span>
          </div>
        </div>

        <footer className="site-foot">
          <div className="foot-main">
            <div className="foot-brand">
              <div className="foot-logo"><Mark />SCENESCORE</div>
              <p className="foot-mission dim">A local listening instrument that turns the emotional tone of a conversation into a quiet, adaptive instrumental score.</p>
              <div className="foot-badge mono"><span className="pulse-dot" /> LOCAL-FIRST · NO RECORDINGS STORED</div>
            </div>
            <div className="foot-links">
              <div className="foot-col">
                <span className="foot-head mono">SESSION</span>
                <a href="#studio" data-hover>Console</a>
                <a href="#studio" data-hover>Current score</a>
                <a href="#studio" data-hover>Library</a>
              </div>
              <div className="foot-col">
                <span className="foot-head mono">MODES</span>
                <a href="#top" data-hover>Demo</a>
                <a href="#top" data-hover>Live</a>
                <a href="#studio" data-hover>Import music</a>
              </div>
              <div className="foot-col">
                <span className="foot-head mono">PRIVACY</span>
                <a href="https://openrouter.ai/privacy" target="_blank" rel="noreferrer" data-hover>Provider policy</a>
                <a href="#studio" data-hover>What leaves</a>
                <a href="#top" data-hover>Back to top</a>
              </div>
            </div>
          </div>
          <div className="foot-bottom">
            <span>© 2026 SCENESCORE — LOCAL INSTRUMENT</span>
            <span>LOCAL-FIRST · NO TELEMETRY</span>
            <a href="#top" className="foot-top" data-hover>TOP ↑</a>
          </div>
        </footer>
      </main>
    </>
  );
}