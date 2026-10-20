# SceneScore handoff

The previous scaffold was repaired into an integrated local application. Current implementation details and setup commands are in README.md. The old audit describes the prior revision, not the current status.

## Implemented

- React/TypeScript/Vite interface connected to session control, capture, selection and Web Audio playback.
- Complete mono PCM16/16-kHz microphone WAV segments via AudioWorklet and a worker, with continuous resampling and bounded queues.
- Local Whisper Tiny CPU inference, explicit pinned download/verification helper, isolated Python dependencies and framed process communication.
- OpenRouter strict JSON Schema, immutable balanced catalogue shortlist, independent validation and backend-only keys.
- Fresh-speech scheduling, single-flight requests, revision/gap/age checks, provider backoff and manual override.
- Two confident observations, 45-second minimum dwell and acknowledgement-based application.
- Five-second equal-power fades, actual master volume/mute, looping, failed-load holds and explicit blocked-audio retry.
- Demo dialogue/decisions using the real policy and playback pipeline, with separately labelled synthetic audio.
- Stop and late-result cancellation, early capability ownership, TTL eviction and conversational-data cleanup.
- Transactional music import, pending rights review, exact licence/version matching, hash/duration checks, safe paths, credits and range serving.
- Local Host/Origin/capability/write-token checks; no default recording/transcript persistence.
- Root environment/path resolution, working npm scripts, production SPA serving and setup documentation.

## Verification

| Check | Result |
| --- | --- |
| Shared/web/server type checks | Passed |
| Unit/controller/HTTP tests | 119 passed, 0 failed, 0 skipped |
| Production Vite frontend and Node build | Passed |
| Clean source copy, cached dependency install with lifecycle scripts disabled | 237 packages installed; build, type checks and 119 tests passed |
| Catalogue verification and coverage | Passed; empty licensed catalogue reported accurately |
| Isolated Python dependency check | Passed |
| Real Tiny model load, silence and JSON-line worker CLI | Passed |
| Real Tiny ASR encoder/decoder on synthetic tone | Passed; no speech-accuracy claim |
| Node launch of actual Python worker | Sandbox rejected subprocess creation with `spawn EPERM`; standalone Python and adapter tests passed |
| Playwright specification collection | Passed; 5 Chromium specs |
| Playwright/browser execution | Blocked by `spawn EPERM` / Chromium IPC access denial |
| OpenRouter live request | Not run; no API key configured |
| Fresh publisher model verification / starter music download | Connections refused (`WinError 10061`) |

The test runner uses Node 24 with test isolation disabled, so core tests do not require child-process workers. Tests invoke production code and include regression cases for the original defects; constant/conceptual assertions were removed. Web Audio is represented by test doubles in those unit/controller checks. Actual browser/audio verification is a separate outstanding check.

## Assets and external work

Installed: seven generated synthetic Demo pads and four existing Whisper Tiny model files. Installed eligible licensed music: **zero**. The source registry and acquisition/import workflow exist; the 1,000-recording target is not acquired or claimed.

The isolated root `.venv` is prepared and tested. Existing model weights run locally; fresh publisher provenance verification remains blocked by network access. Run `npm run setup:model` on a connected machine to install a publisher-verified copy, followed by `npm run setup:model -- --verify`.

Live automatic analysis needs an operator-supplied OpenRouter key in the root `.env`. No key was invented, exposed or embedded in frontend output. Provider calls are mocked in tests.

Chromium was attempted directly as well as through Playwright. Windows sandbox permissions prevented IPC/process startup. A Firefox screenshot attempt also failed after a Windows registry error; its owned helper processes were stopped. No successful browser run, real microphone session, human headphone check or Firefox compatibility check is claimed. The shipped browser specs use a fake device, automated permissions and isolated data; run `npm run test:e2e` in an environment that permits browser processes.

See VERIFICATION.md for commands and scope. These are external verification/acquisition limits, not placeholders standing in for required production functions.
