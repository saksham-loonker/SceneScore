#!/usr/bin/env python3
"""Explicit installation of an immutable Whisper Tiny revision; no session-time download."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import tempfile
import urllib.request

REPOSITORIES = {
    "tiny": ("Systran/faster-whisper-tiny", "d90ca5fe260221311c53c58e660288d3deb8d356"),
}
REQUIRED = ("config.json", "model.bin", "tokenizer.json", "vocabulary.txt")

def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()

def git_blob_sha(path):
    h = hashlib.sha1()
    h.update(("blob " + str(path.stat().st_size) + "\0").encode())
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()

def verify_directory(directory):
    record = json.loads((directory / "provenance.json").read_text(encoding="utf-8"))
    if record.get("verification") != "pinned-publisher-metadata":
        raise ValueError("No publisher-verified model provenance; run setup:model with network access")
    for name in REQUIRED:
        path = directory / name
        if digest(path) != record["files"][name]["sha256"]:
            raise ValueError("Model checksum mismatch: " + name)
    return record

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", choices=tuple(REPOSITORIES), default="tiny")
    parser.add_argument("--output", default="models/whisper-tiny")
    parser.add_argument("--verify", action="store_true")
    args = parser.parse_args()
    output = Path(args.output).resolve()
    if args.verify or os.environ.get("HF_HUB_OFFLINE") == "1":
        print(json.dumps(verify_directory(output), indent=2))
        return
    repo, revision = REPOSITORIES[args.model]
    with urllib.request.urlopen(
        "https://huggingface.co/api/models/" + repo + "/revision/" + revision + "?blobs=true", timeout=30
    ) as response:
        metadata = json.load(response)
    if metadata.get("sha") != revision:
        raise ValueError("Publisher revision did not match the pinned commit")
    remote = {item["rfilename"]: item for item in metadata["siblings"]}
    output.parent.mkdir(parents=True, exist_ok=True)
    staging = Path(tempfile.mkdtemp(prefix=".whisper-staging-", dir=output.parent))
    backup = None
    installed = False
    try:
        files = {}
        for name in REQUIRED:
            expected = remote[name]
            target = staging / name
            with urllib.request.urlopen("https://huggingface.co/" + repo + "/resolve/" + revision + "/" + name, timeout=60) as response:
                with target.open("wb") as dest:
                    shutil.copyfileobj(response, dest)
            if target.stat().st_size != expected["size"]:
                raise ValueError("Model size mismatch: " + name)
            if expected.get("lfs"):
                if digest(target) != expected["lfs"]["sha256"]:
                    raise ValueError("Publisher SHA-256 mismatch: " + name)
            elif git_blob_sha(target) != expected["blobId"]:
                raise ValueError("Publisher Git blob mismatch: " + name)
            files[name] = {"sha256": digest(target), "size": target.stat().st_size}
        record = {"repository": repo, "revision": revision, "verification": "pinned-publisher-metadata", "licence": "MIT", "files": files}
        (staging / "provenance.json").write_text(json.dumps(record, indent=2), encoding="utf-8")
        verify_directory(staging)
        if output.exists():
            backup = Path(tempfile.mkdtemp(prefix=".whisper-backup-", dir=output.parent))
            backup.rmdir()
            output.rename(backup)
        try:
            staging.rename(output)
            installed = True
        except Exception:
            if backup:
                backup.rename(output)
            raise
        print("Installed publisher-verified Whisper Tiny at " + str(output))
    finally:
        # Only task-owned staging/backup directories directly below the checked model parent.
        for candidate in (staging, backup if installed else None):
            if candidate and candidate.exists():
                if candidate.parent.resolve() != output.parent.resolve() or not candidate.name.startswith((".whisper-staging-", ".whisper-backup-")):
                    raise ValueError("Unexpected cleanup path")
                shutil.rmtree(candidate)

if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        raise SystemExit("Model setup failed: " + str(error))
