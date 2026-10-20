# Whisper and runtime notices

The default multilingual Tiny model originates from OpenAI Whisper. The converted model source is [Systran/faster-whisper-tiny](https://huggingface.co/Systran/faster-whisper-tiny), whose model card identifies MIT licensing. The setup helper pins revision `d90ca5fe260221311c53c58e660288d3deb8d356` and verifies downloaded files against that revision's publisher metadata.

Keep the relevant notices when redistributing models or runtimes:

- [OpenAI Whisper licence](https://github.com/openai/whisper/blob/main/LICENSE)
- [faster-whisper licence](https://github.com/SYSTRAN/faster-whisper/blob/master/LICENSE)
- [CTranslate2 licence](https://github.com/OpenNMT/CTranslate2/blob/master/LICENSE)
- Additional dependency notices in their installed distributions.

Weights are ignored by Git and are not bundled as source assets. The four pre-existing local files loaded successfully during verification, but their origin/checksums were not freshly matched to publisher metadata because external connections were refused. The setup helper's `--verify` requires its successful `provenance.json`; it does not silently treat mere file existence as publisher verification.

The isolated Python lockfile was tested on Windows/Python 3.11 without PyTorch. No system FFmpeg executable is needed for the microphone PCM WAV path. Decoder execution on a synthetic tone and silence handling do not establish real-world transcription accuracy.
