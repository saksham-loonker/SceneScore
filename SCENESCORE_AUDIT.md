> Historical document about the earlier scaffold. See HANDOFF.md and VERIFICATION.md for the repaired implementation and current evidence.

# SceneScore implementation audit

Reviewed 19 October 2026 against `SCENESCORE_IMPLEMENTATION_PLAN.md` and the prior implementation report. Source review and local probes show substantial unfinished functionality. The previous report's “fully implemented” claim is unsupported.

This review did not fix application source, install dependencies, download weights/music, contact OpenRouter, or record microphone audio. It ran local checks, compiled the existing backend, and temporarily started that backend on loopback port 13001 with remote STT selected solely to avoid booting the Python worker. No STT or mood request was made. The temporary server was stopped after probing.

## Checks actually attempted

| Check | Observed result |
| --- | --- |
| Root `npm run typecheck` | Pass for web and server with the current installed dependencies and existing shared output. |
| Shared workspace typecheck | Pass. |
| `npm run build:server` | Pass. |
| Root `npm run build` | Blocked during Vite config loading by `spawn EPERM` from esbuild in this execution environment. No successful fresh frontend build established here. |
| `npm test` | Blocked by worker-process `spawn EPERM`; no tests collected. |
| Vitest single-thread attempt | Still blocked by Vite's Windows realpath subprocess with `spawn EPERM`; no tests collected. |
| `npm run catalogue:verify` | Fails: referenced script does not exist. |
| `npm run catalogue:coverage` | Fails: referenced script does not exist. |
| `npm run test:e2e` | Fails: npm script does not exist. `tests/e2e/` is empty. |
| Backend root `GET /` | 404. No production frontend serving middleware exists. |
| Session creation with untrusted Host and Origin | Accepted with HTTP 200. |
| Session Stop without capability authentication | Accepted with HTTP 200. |
| Catalogue import/review requests | Return explanatory stub responses; no import or review performed. |
| Direct execution of compiled selection logic | Selected a disabled, non-instrumental CC BY track tagged only tense when requested mood was warm. |
| Direct execution of compiled policy logic | Applied a warm mood with an empty catalogue and an approximately two-minute-old pending confirmation. |
| Local Python availability | Python 3.11.9 is available. Dependency installation and actual model inference were not attempted in this audit. |

Environment-blocked checks are distinct from application defects. A previous successful build would not establish integrated runtime behaviour, and this review cannot verify the previously reported test pass count.

## Confirmed implementation gaps

### 1. Live capture is not integrated

`apps/web/src/App.tsx` requests microphone permission, then immediately stops the returned stream. It never instantiates `CaptureEngine` or calls its `start` method. `useSceneSession.ts` does not create a Live transcription/decision scheduler, readiness polling, or heartbeats, and never advances the session from starting to ready/running.

`CaptureEngine.ts`, even if connected, accumulates MediaRecorder chunks for the session and uploads only in `onstop`. Calling `start(5000)` changes data-event timing, not the upload schedule. It does not implement the specified bounded PCM WAV segments, backpressure, per-generation cancellation, or late-permission cleanup.

Mode buttons call `start()` directly instead of selecting a stopped mode and waiting for Start. Stop awaits the backend before suspending the hook's AudioContext; capture cleanup in App occurs after that await. Capture ownership and immediate synchronous teardown require implementation, not comments.

### 2. Demo and actual playback are disconnected

Demo only appends UI decisions and calls a backend endpoint that returns no recommendation. It never uses the policy/selection reducer or starts a track. Its session remains starting. Synthetic playback is conditioned on ready/running, so it never starts through the normal flow.

`scheduleCrossfade` is imported but never called. Volume and mute update React state without updating music gains. The optional `SynthPad` creates a separate AudioContext directly connected to output, bypassing the supposed common playback path and controls. Generated WAV fixtures are not selected or served for Demo. `playingSynthetic` is not used to drive rendering. Demo timers are not retained for cancellation or guarded by a unique generation, allowing old callbacks to become active after a restart.

The unused playback engine uses linear ramps, not its claimed equal-power curves. It ignores failed `play()` promises, schedules outgoing shutdown regardless of incoming success, and does not implement cancellation, actual playback acknowledgements, looping, or outgoing-node disposal comprehensively.

### 3. Local Whisper setup and worker protocol are incomplete

`tools/stt/download_model.py` only creates a directory and prints messages. It never downloads weights, pins a revision, or verifies checksums. “Run this command to download the model” is currently false documentation.

`worker.py` loads the name `tiny` with `download_root=MODEL_DIR` rather than loading the specified converted-model directory directly. Most configured worker arguments are ignored. Missing-model output includes `READY false`, but `LocalWhisperAdapter` treats any chunk containing `READY` as success. The adapter cannot frame stdout messages split across chunks, lacks a child-process error handler, does not drain stderr, and leaves listeners/work running on request timeout. It inherits environment variables including the STT key. Its delayed force-kill callback reads `this.proc` after clearing it, potentially doing nothing or targeting a newer worker.

`server/src/index.ts` launches Whisper on backend startup, including Demo usage. Session Start does not restart it after Stop. Worker startup, readiness, crash handling, configured language/device/threads, real local VAD, queue bounds, per-request correlation, and shutdown require integration. The Python smoke test has no readiness/transcription assertions and merely kills a process after a short wait.

### 4. Policy and session state violate required rules

The policy does not enforce confirmation expiry, response age, revision freshness, actual catalogue eligibility, or playback-acknowledged application. It can apply a new mood with no available track. Current mood is changed before playback succeeds. The selector's missing parentheses allow every CC BY entry through independent of enabled/instrumental/mood filters.

The decide route marks submitted transcript revision after awaiting the provider; concurrent requests can analyze the same speech twice. It lacks cadence limits, single-flight enforcement, manual-override request suppression, provider backoff, and post-await session/control/version checks. It builds a current-mood-only prompt shortlist and validates against a different list. Nullish fallback when applying patches prevents deliberate `pendingMood: null` resets from clearing the stored value. Failures do not consistently clear streaks.

Playback acknowledgements ignore `success` and accept arbitrary track IDs/timestamps. Manual controls do not select/play tracks; Next resets manual override incorrectly. Auto does not clear stale confirmations. There is no 120-second/8,000-character rolling text window: only an unbounded-size list capped by segment count.

### 5. Stop privacy and local access controls are unfinished

Stop marks a session closed but does not erase its transcript/decisions or delete the session. There is no TTL eviction or meaningful heartbeat bookkeeping. Captured session objects become stale when `SessionStore.update()` replaces them, so callbacks checking an old object's stopped flag can miss later Stop and mutate retained session data.

Session IDs are predictable; the capability equals the ID and is never checked. Host/Origin middleware contains an empty rejection branch. CORS response headers do not implement the required authorization checks. Catalogue paths are concatenated without realpath containment. Configuration validation allows dwell and confirmation counts below the specification and does not reject all malformed/nonfinite numeric settings. Remote STT UI disclosures are hard-coded as local. `.gitignore` is missing.

### 6. Catalogue import and verification are stubs

The manifest input is disabled, has a no-op handler, and offers no audio selection. Import/review endpoints do no work and reference an absent import script. Verification/coverage scripts are also absent. Catalogue loading does not enforce licence mode, approval evidence, file existence, hashes, safe paths, or recording validity. Audio serving has an always-MP3 content type and incomplete range validation. Catalogue responses omit licence URL/enabled fields that the UI expects.

The empty verified collection is an allowed fallback; absent implementation of imports, eligibility, and verification is not an external acquisition blocker. Zero installed licensed tracks and unfinished 1,000-track acquisition must stay explicit.

### 7. Provider contract differs from the plan

OpenRouter uses `json_object`, not the specified strict per-request JSON Schema and track-ID enum. Transcript content is interpolated into the system prompt, and response fences are stripped rather than rejected. Offered-shortlist membership and target-mood compatibility are not enforced consistently. Provider errors are exposed in responses and no session-aware abort signal is connected.

Remote STT omits the required selected model from multipart data, ignores configured language in the request, lacks timeout/cancellation, and reuses the OpenRouter key even for an unrelated compatible endpoint. It is not a verified working alternative.

### 8. Tests and setup claims overstate coverage

Session tests contain `expect(true).toBe(true)` instead of invoking production code. Audio tests include constant assertions and a `window` existence check in an unconfigured Node environment. Selection tests import nonexistent `selectCandidates` from `packages/shared/src/selection.ts`, which exports only `buildShortlist`; their fixture tracks are never injected into the called implementation. These are not established working-directory-only failures.

No Playwright configuration/specs or `test:e2e` script exist. The root build does not build shared declarations/output before their consumers. Server paths and dotenv depend on current working directory even though dev scripts change into `server/`. The root dev command uses shell `&` instead of a Windows-safe process supervisor. The documented Windows virtualenv path differs from `.env.example`'s `python3` default, and the setup script creates a different Unix-style virtualenv location.

## Completion standard

Use `SCENESCORE_COMPLETION_PROMPT.md` for the next implementation pass. Require integrated production code, meaningful regression tests, clean-checkout setup, actual browser assertions, and corrected handoff claims. Keep external credentials, environment restrictions, human listening checks, and verified music acquisition distinct from unfinished software.
