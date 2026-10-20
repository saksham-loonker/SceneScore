#!/usr/bin/env python3
"""Offline real-model smoke checks. Optional --speech must be a synthetic/licensed 16-kHz WAV."""
import argparse
import io
import json
from pathlib import Path
import time
import wave
from worker import load_model, transcribe, serve

def silence(seconds=2):
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav:
        wav.setparams((1, 2, 16000, 0, "NONE", "not compressed"))
        wav.writeframes(b"\0\0" * int(seconds * 16000))
    return buffer.getvalue()

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model-dir", default=str(Path(__file__).resolve().parents[2] / "models/whisper-tiny"))
    parser.add_argument("--speech")
    parser.add_argument("--expected", default="conversation music")
    args = parser.parse_args()
    start = time.perf_counter()
    model = load_model(args.model_dir)
    assert transcribe(model, silence())["text"] == "", "Silence hallucinated speech"
    import base64
    request = {"id": "silence", "audio": base64.b64encode(silence()).decode()}
    incoming = io.StringIO(json.dumps(request) + "\n")
    outgoing = io.StringIO()
    serve(model, incoming, outgoing)
    messages = [json.loads(line) for line in outgoing.getvalue().splitlines()]
    assert messages[0] == {"type": "ready", "ready": True}
    assert messages[1]["id"] == "silence" and messages[1]["text"] == ""
    # Exercise actual ASR, without making a speech-accuracy claim.
    import numpy as np
    tone = (np.sin(np.arange(16000, dtype=np.float32) * (2 * np.pi * 440 / 16000)) * 0.1).astype(np.float32)
    segments, info = model.transcribe(tone, language="en", beam_size=1, temperature=0,
        condition_on_previous_text=False, vad_filter=False)
    decoded = list(segments)
    assert info.duration >= 0.99
    assert all(np.isfinite(segment.avg_logprob) for segment in decoded)
    print("PASS: actual ASR encoder/decoder executed on a synthetic non-speech tone")
    if args.speech:
        result = transcribe(model, Path(args.speech).read_bytes(), "en")
        words = result["text"].lower()
        assert all(word in words for word in args.expected.lower().split()), "Expected speech words were not recognized"
        print("PASS: expected speech words recognized (content omitted)")
    print("PASS: actual Tiny model loading, silence and framed protocol; elapsed %.2fs" % (time.perf_counter() - start))

if __name__ == "__main__":
    main()
