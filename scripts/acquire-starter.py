#!/usr/bin/env python3
"""Download publisher-labelled CC0 candidates for local review; never auto-approve music."""
import argparse
from html.parser import HTMLParser
import hashlib
import json
from pathlib import Path
import urllib.parse
import urllib.request

PAGE = "https://opengameart.org/content/orchestral-and-world-music-pack"
LICENCE = "https://creativecommons.org/publicdomain/zero/1.0/"

class Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []
    def handle_starttag(self, tag, attrs):
        if tag == "a":
            value = dict(attrs).get("href")
            if value:
                self.links.append(urllib.parse.urljoin(PAGE, value))

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", default="catalogue/incoming/starter")
    parser.add_argument("--limit", type=int, default=7, choices=range(1, 13))
    args = parser.parse_args()
    with urllib.request.urlopen(PAGE, timeout=20) as response:
        html = response.read(2 * 1024 * 1024).decode("utf-8")
    links = Links()
    links.feed(html)
    if not any(link.rstrip("/") == LICENCE.rstrip("/") for link in links.links) or "Ragnar Random" not in html:
        raise ValueError("Publisher/CC0 evidence changed; review the source before downloading")
    candidates = list(dict.fromkeys(link for link in links.links
        if urllib.parse.urlparse(link).scheme == "https"
        and urllib.parse.urlparse(link).hostname == "opengameart.org"
        and urllib.parse.urlparse(link).path.lower().endswith(".ogg")))[:args.limit]
    if not candidates:
        raise ValueError("No candidate recordings found")
    output = Path(args.output).resolve()
    output.mkdir(parents=True, exist_ok=True)
    tracks = []
    for index, url in enumerate(candidates):
        with urllib.request.urlopen(url, timeout=60) as response:
            data = response.read(20 * 1024 * 1024 + 1)
        if len(data) > 20 * 1024 * 1024 or not data.startswith(b"OggS"):
            raise ValueError("Download was not a bounded OGG recording")
        sha = hashlib.sha256(data).hexdigest()
        filename = sha + ".ogg"
        target = output / filename
        if target.exists() and hashlib.sha256(target.read_bytes()).hexdigest() != sha:
            raise ValueError("Existing candidate file differs")
        target.write_bytes(data)
        title = Path(urllib.parse.unquote(urllib.parse.urlparse(url).path)).stem.replace("_", " ")
        tracks.append({"id": "ragnar-" + sha[:16], "title": title, "creator": "Ragnar Random",
            "sourceUrl": PAGE, "licence": "CC0-1.0", "licenceUrl": LICENCE,
            "attribution": title + " ? Ragnar Random; publisher-labelled CC0",
            "modifications": [], "moods": ["neutral"], "intensity": 0.3, "instrumental": True,
            "relativeAudioPath": filename, "enabled": True, "sha256": sha,
            "verification": {"status": "pending", "evidenceUrl": PAGE, "reviewedAt": None, "reviewedBy": None,
                "licenceNotice": "Publisher submission lists CC0. Recording, instrumental content and provisional mood tags still require local review."}})
    (output / "manifest.json").write_text(json.dumps({"schemaVersion": 1, "tracks": tracks}, indent=2), encoding="utf-8")
    print("Downloaded %d candidates, zero approvals. Audition and edit mood/intensity before import." % len(tracks))
    print("npm run catalogue:import -- \"" + str(output / "manifest.json") + "\" \"" + str(output) + "\"")

if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        raise SystemExit("Starter acquisition failed: " + str(error))
