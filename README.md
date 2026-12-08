# SceneScore

SceneScore is a local React/TypeScript/Vite app with a small Node backend. It turns conversation tone into quiet instrumental music. Local Whisper Tiny handles speech recognition; OpenRouter receives recent transcript text and recommends a validated mood and catalogue track ID.

**Demo is the default.** Its dialogue and recommendations are simulated, but it uses the real selection, confirmation, playback, volume, mute and crossfade code. Live requires an explicit Start click, working transcription setup and an OpenRouter key.

## Run locally

Use Node 24+ and npm 10+. Python is optional for Demo.

```powershell
npm ci --ignore-scripts
if (!(Test-Path .env)) { Copy-Item .env.example .env }
npm run build
npm start
```

Dependency lifecycle scripts are unnecessary for this production build. The command above also works where this sandbox blocks dependency subprocesses; an isolated clean source copy was installed, built and tested this way.

Open **http://localhost:3001**. Choose Demo, check **Enable synthetic demo audio**, then click Start. Seven original procedural pads let you try audio without keys or licensed downloads. They are labelled Demo assets and never count as licensed recordings.

The first simulated observation arrives after 15 seconds. Warm is confirmed after 30 seconds but held until the current track reaches 45 seconds; the crossfade takes five seconds. Later observations demonstrate ambiguity, playful tone and a simulated provider failure. Stop clears the session and silences music.

For source development, use `npm run dev`, then open http://localhost:5173. It starts Vite and the backend together. Root `.env` changes require a backend restart. The production build uses Vite with TypeScript's in-process compiler; it does not require an external esbuild service.

## The interface

SceneScore ships a dark, technical, local-first interface (Inter + JetBrains Mono, subtle animated background, grain and vignette, custom cursor on fine pointers). A first-run welcome explains the three steps and never blocks the controls. The console keeps the current mood and track, transport, volume/mute, mood direction, a live decision log, credits, and the local library in one place.

### Install as an app (optional)

The production build is an installable PWA. Serve it (`npm start`) and open **http://localhost:3001** in a Chromium browser, then use the browser's **Install / Add to Home Screen** action. The app-shell service worker caches only static assets for offline launch; API calls and audio streams are never cached. Reduced-motion preferences disable the ambient animation and transitions.

## Live with local Whisper Tiny

Use Python 3.11. The setup creates an isolated root `.venv`; PyTorch and a GPU are not required.

```powershell
npm run setup:python
npm run setup:model
```

If running Python directly is preferable on Windows:

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r tools/stt/requirements.lock.txt
.\.venv\Scripts\python.exe tools/stt/download_model.py --model tiny --output models/whisper-tiny
```

On macOS/Linux, use `python3 -m venv .venv` and `.venv/bin/python`. Windows with Python 3.11 was the tested environment.

Set `OPENROUTER_API_KEY` in the **root** `.env`, keep `STT_PROVIDER=local-whisper`, and restart the backend. An empty `WHISPER_PYTHON` selects the root virtual environment automatically. All relative paths resolve from this workspace, including when the backend starts from its own directory.

The default mood model is `nvidia/nemotron-3.5-super-vl:free`. It interprets text, not microphone audio. The model-download helper pins the converted Tiny repository to commit `d90ca5fe260221311c53c58e660288d3deb8d356`, checks publisher metadata and installs atomically. Subsequent inference uses local files with networking disabled. Verify a helper-installed model with `npm run setup:model -- --verify`.

The existing four model files in this workspace passed real loading, silence, protocol and synthetic-tone ASR checks. Fresh source/checksum verification could not be repeated because external download connections were refused. A successful local load does not establish provenance or speech-recognition accuracy.

In the app, select Live and then Start. Model readiness is checked before microphone permission. Stop immediately stops browser tracks, cancels pending work and clears conversational buffers. A failed or unclear API response keeps the current soundtrack. Use headphones to reduce microphone pickup of the music.

Whisper Tiny can struggle with noise, overlapping speakers, names and mixed-language speech. Set `STT_LANGUAGE=en`, `hi`, or another supported code when appropriate; empty requests automatic detection. The optional `tiny.en` setting requires matching separately installed English-only converted weights. The bundled download helper installs multilingual `tiny`.

## What leaves the computer

With local transcription, microphone audio goes only to the browser, local Node process and local Python worker. Recent transcript text goes to OpenRouter and its configured model provider. SceneScore does not save recordings or transcripts by default; in-memory context is capped at 120 seconds and 8,000 characters. Model files and explicitly imported music persist locally.

The requested free NVIDIA endpoint discloses logging for security and product improvement and advises against submitting confidential/personal data. Use non-sensitive trial conversations with that endpoint. Provider retention is separate from SceneScore's local non-persistence. See the [model notice](https://openrouter.ai/nvidia/nemotron-3.5-super-vl:free) and [OpenRouter privacy policy](https://openrouter.ai/privacy).

Remote transcription is optional: explicitly configure `STT_PROVIDER=openrouter` or `compatible`, `STT_BASE_URL`, `STT_MODEL` and credentials. A compatible service requires its own `STT_API_KEY`. The interface shows the actual audio recipient. There is no automatic cloud fallback; remote STT costs are separate from the free mood model. Free model quotas can interrupt continuous use.

## Music catalogue

The installed licensed catalogue is **empty**. Seven synthetic Demo pads are separate assets. The 1,000-recording collection remains an acquisition target, not an installed or verified count.

The app accepts instrumental CC0, CC BY 3.0 and CC BY 4.0 recordings with source and licence evidence. Default `cc0-only` excludes CC BY; use `CATALOGUE_LICENCE_MODE=cc0-and-cc-by` for the expanded mode. CC BY music is not public domain. No copyrighted film score is presented as open-source music.

Open Library ? Import local audio and a manifest. Download the manifest template, replace every example field with the actual recording's information, choose the matching WAV/MP3/OGG files, and import. Imports are transactional and limited to 32 files / 40 MB; hashes and duration are calculated from the audio. Imported approval claims are discarded. Each recording remains pending until you review its actual rights, instrumental content and licence notice and confirm the local review. Current and fading-out track credits remain visible.

Template fields include ID, title, creator, source URL, exact licence/URL, attribution, modifications, moods, intensity, instrumental status, audio filename and evidence notice. The template is an example, not a verified track. Verify both composition and recording rights. Looping, volume adjustment and crossfades are playback processing.

CLI tools:

```powershell
npm run catalogue:verify
npm run catalogue:coverage
npm run catalogue:import -- path/to/manifest.json path/to/audio-directory
npm run catalogue:fetch-starter
```

The optional starter downloader checks a fixed publisher page and downloads CC0-labelled candidates for review; it never approves them. External downloads were refused in this environment, so no candidate music was installed. See `catalogue/sources.json`. Expand in reviewed stages (starter, 100, then 1,000 distinct recordings); report CC0 and CC BY counts separately.

## Checks

```powershell
npm run typecheck
npm test
npm run build
npm run catalogue:verify
npm run catalogue:coverage
npm run test:whisper
npx playwright install chromium
npm run test:e2e
```

The Node 24 test runner executes production policy, selection, schemas, controller, audio, worker-adapter and HTTP integration tests. Browser logic is compiled for those tests; a test double for Web Audio does not establish real acoustic quality. Provider HTTP is mocked and requires no keys. Catalogue and capture fixtures are isolated from installed assets.

The Whisper smoke test uses actual local weights, checks silence/protocol and exercises the encoder/decoder on a synthetic tone. To test recognition, supply a licensed/original mono PCM16/16-kHz speech fixture with `npm run test:whisper -- --speech path/to/speech.wav --expected "conversation music"`. No microphone is used by these checks.

Five Playwright specs cover actual Demo audio/output gain, the scripted timeline, real-time fades, mode selection and fake-device Live WAV capture/Stop. They use automated fake microphone permissions and an isolated catalogue. Their execution is blocked here by subprocess/Chromium IPC permissions; they are not reported as passing. Human headphone listening, Firefox checks and real OpenRouter calls remain unverified.

See [HANDOFF.md](HANDOFF.md) for current evidence and external limitations. The older audit and completion prompt are historical documents about the previous implementation.

## Troubleshooting

If the backend cannot launch Python, check `WHISPER_PYTHON` and run the isolated setup. Avoid mixing this environment with a global PyTorch installation; that caused an OpenMP conflict during the initial check. The isolated environment resolved it.

Missing/corrupt weights produce a setup error before microphone permission. No-key Live attempts stop before capture; Demo still works. If audio is blocked, use Resume audio to retry the pending choice. If a mood has no eligible recording, the existing track stays. Empty libraries can always use the explicit synthetic Demo option.

The backend binds loopback only. Host/Origin checks, per-session capabilities and local write tokens protect operations. Keep the service local. Remove imported tracks through local catalogue maintenance while stopped; do not delete audio still referenced by approved rows.
