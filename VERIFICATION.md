# Verification record - 20 October 2026

Runtime: Windows, Node 24.21.0, Python 3.11.9. Application source and generated builds were checked in this workspace.

| Command/check | Observed result |
| --- | --- |
| `npm run typecheck` | Shared, frontend and backend pass |
| `npm test` | 119 tests pass; none skipped |
| `npm run build` | Generates seven Demo WAVs; Vite frontend and Node compile pass |
| `npm run catalogue:verify` | Pass; zero installed recordings |
| `npm run catalogue:coverage` | Zero CC0 / CC BY tracks and zero mood coverage |
| `.venv/Scripts/python.exe -m pip check` | No broken requirements |
| `.venv/Scripts/python.exe tools/stt/test_worker.py` | Real model loads; silence/protocol pass; actual ASR executes on synthetic tone |
| Direct Python worker CLI with a synthetic silence request | Correct ready and correlated empty result JSON |
| Actual Node-to-Python worker launch | `spawn EPERM`; standalone Python inference and production-adapter test doubles checked separately |
| Clean source copy `npm ci --offline` | Dependency lifecycle subprocess rejected with `spawn EPERM` |
| Clean source copy `npm ci --offline --ignore-scripts` | 237 packages installed; production build, all type checks and all 119 tests pass |
| Production loopback HTTP probes | HTML, script, worklet, manifest template and Demo audio return 200; unknown API returns 404; config does not launch Whisper |
| Playwright `--list` | Five Chromium specifications collected |
| Playwright execution | `Error: spawn EPERM` before browser tests could run |
| Direct headless Chromium attempt | Windows named-pipe/IPC access denial; browser self-terminated |
| Direct headless Firefox screenshot attempt | Registry access failure, no screenshot; owned helper processes terminated |
| Pinned model setup helper | Network connection refused (`WinError 10061`); existing weights preserved |
| Starter acquisition helper (`--limit 1`) | Network connection refused; no tracks installed |
| Synthetic speech generation through installed Windows SAPI | Unavailable in this environment; word-recognition accuracy not tested |

The core suite covers JSON, offered IDs, licence eligibility, selection, confirmations, dwell boundaries, stale/duplicate work, actual gain scheduling, blocked-play retry, file integrity, transactional imports, session cleanup, worker framing, provider requests and local HTTP operations. HTTP and controller tests use isolated fixtures and mocked external services. No user microphone was accessed.

A metadata-cache timestamp collision was detected during a full run and fixed: direct eligibility checks, audio serving and playback acknowledgement now verify current file hashes. A stale Demo state-snapshot defect was also caught and fixed through production-controller tests.

Further regressions verify transcript expiry during quiet/manual sessions and that failure to write a derived credits report cannot delete an already committed imported recording. Browser selectors now use explicit Start/Stop accessible names and native keyboard interaction for the volume slider; collecting a browser specification does not verify its execution.

The isolated Python environment was installed from locally cached wheels. Global Python packages were not modified; the global OpenMP conflict was resolved by isolation, not by enabling an unsafe duplicate-runtime override.

The failed browser and external-resource checks are not counted as passes. Real speech accuracy, physical audio quality, Firefox/Safari behaviour and real OpenRouter integration remain unverified. A loaded existing model is not labelled as freshly publisher-verified. No fabricated catalogue entries, tracks, licences, secrets or test pass results were added.
