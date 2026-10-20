#!/usr/bin/env python3
"""Bounded JSON-line local transcription. Never writes audio or transcript files."""
import argparse
import base64
import io
import json
import os
from pathlib import Path
import sys
import wave

os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"

def load_model(directory, device="cpu", compute_type="int8", threads=2):
    from faster_whisper import WhisperModel
    required = ("model.bin", "config.json", "tokenizer.json", "vocabulary.txt")
    if not all((Path(directory) / name).is_file() for name in required):
        raise ValueError("Missing model files")
    return WhisperModel(str(directory), device=device, compute_type=compute_type, cpu_threads=threads, local_files_only=True)

def transcribe(model, wav_bytes, language=None):
    import numpy as np
    if len(wav_bytes) > 1024 * 1024:
        raise ValueError("Audio too large")
    with wave.open(io.BytesIO(wav_bytes), "rb") as wav:
        if (wav.getnchannels(), wav.getsampwidth(), wav.getframerate()) != (1, 2, 16000):
            raise ValueError("Expected mono PCM16 16-kHz WAV")
        samples = np.frombuffer(wav.readframes(wav.getnframes()), dtype="<i2").astype(np.float32) / 32768.0
    if len(samples) > 160000:
        raise ValueError("Audio too long")
    if not len(samples) or float(np.sqrt(np.mean(samples * samples))) < 0.002:
        return {"text": "", "language": language}
    segments, info = model.transcribe(samples, language=language, task="transcribe", beam_size=1,
        temperature=0, condition_on_previous_text=False, vad_filter=True)
    kept = []
    for segment in segments:
        if segment.compression_ratio > 2.4 or (segment.no_speech_prob > 0.6 and segment.avg_logprob < -1):
            continue
        text = segment.text.strip()
        if text and len(set(text.lower().split())) > 1:
            kept.append(segment)
        elif text and len(text.split()) <= 2:
            kept.append(segment)
    return {
        "text": " ".join(segment.text.strip() for segment in kept)[:8000],
        "language": info.language,
        "quality": {
            "avgLogProb": sum(segment.avg_logprob for segment in kept) / len(kept) if kept else None,
            "noSpeechProb": max((segment.no_speech_prob for segment in kept), default=None),
            "languageProb": info.language_probability,
        },
    }

def serve(model, incoming=sys.stdin, outgoing=sys.stdout):
    def emit(value):
        outgoing.write(json.dumps(value, ensure_ascii=True) + "\n")
        outgoing.flush()
    emit({"type": "ready", "ready": True})
    while True:
        line = incoming.readline(1450001)
        if not line:
            return
        if len(line) > 1450000 or not line.endswith("\n"):
            return
        request = {}
        try:
            request = json.loads(line)
            if not isinstance(request, dict):
                raise ValueError("Invalid request")
            data = base64.b64decode(request["audio"], validate=True)
            result = transcribe(model, data, request.get("lang"))
            emit({"type": "result", "id": request["id"], **result})
        except Exception:
            emit({"type": "result", "id": request.get("id"), "error": "transcription_failed"})

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model-dir", required=True)
    parser.add_argument("--device", default="cpu", choices=["cpu"])
    parser.add_argument("--compute-type", default="int8", choices=["int8", "float32"])
    parser.add_argument("--cpu-threads", type=int, default=2)
    parser.add_argument("--model", choices=["tiny", "tiny.en"], default="tiny")
    args = parser.parse_args()
    try:
        model = load_model(args.model_dir, args.device, args.compute_type, args.cpu_threads)
        if bool(model.model.is_multilingual) != (args.model == "tiny"):
            raise ValueError("Installed weights do not match the configured Whisper variant")
    except Exception:
        print(json.dumps({"type": "ready", "ready": False}), flush=True)
        return 1
    serve(model)
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
