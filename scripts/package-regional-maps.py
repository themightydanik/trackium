#!/usr/bin/env python3
"""Compose the two pinned M1.1 archives into a verified immutable Gateway release."""
import argparse
import gzip
import hashlib
import json
import shutil
import subprocess
import tarfile
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REGIONS = {"kyiv-zhytomyr": "domestic", "lviv-rzeszow": "international"}
RELEASE = "20261124-kyiv-zhytomyr-lviv-rzeszow-z13"
SOURCE_DATE = "20261124"
GLYPHS = {f"{start}-{start + 255}.pbf" for start in (0, 256, 512, 768, 1024, 1280, 1792, 8192, 8448)}
NOTICES = ("ATTRIBUTION.txt", "NOTO-SANS-OFL.txt")


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def write_json(path, data):
    path.write_text(json.dumps(data, sort_keys=True, separators=(",", ":")) + "\n")


def extract_verified(archive, pin, target):
    if archive.stat().st_size > 64 * 1024 * 1024 or digest(archive) != pin["archiveSha256"]:
        raise ValueError(f"Input archive checksum mismatch: {archive.name}")
    target.mkdir()
    with tarfile.open(archive, "r:gz") as source:
        members = source.getmembers()
        if (len(members) > 2000 or len({m.name for m in members}) != len(members)
                or any(not m.isfile() or m.size > 512 * 1024 for m in members)):
            raise ValueError("Unexpected input archive entries")
        source.extractall(target, members=members, filter="data")
    for name in ("coverage", "manifest"):
        if digest(target / (name + ".json")) != pin[name + "Sha256"]:
            raise ValueError("Pinned manifest mismatch")


def compose(inputs, output):
    pins = json.loads((ROOT / "docs/maps-m1-1/evidence.json").read_text())["datasets"]
    output = output.resolve()
    if output.is_relative_to(ROOT) or output.exists() or not output.parent.is_dir():
        raise ValueError("Use a new output directory outside the checkout under an existing parent")
    with tempfile.TemporaryDirectory(prefix=".maps-", dir=output.parent) as temp:
        stage = Path(temp)
        tree = stage / "delivery" / "maps"
        tree.mkdir(parents=True)
        manifest = {"release": RELEASE, "regions": [], "tiles": {}}
        shared = [*NOTICES, *("glyphs/" + name for name in sorted(GLYPHS))]
        overlaps = 0
        for region, alias in REGIONS.items():
            pin = pins[alias]
            source = stage / region
            extract_verified(inputs / (pin["release"] + ".tar.gz"), pin, source)
            subprocess.run(["node", ROOT / "scripts/extract-vector-pilot.mjs", source, SOURCE_DATE,
                            ROOT / f"routing/maps/{region}.json", "--verify"], check=True)
            item = json.loads((source / "manifest.json").read_text())
            if len(item["tiles"]) != item["requested"] or set(p.name for p in (source / "glyphs").iterdir()) != GLYPHS:
                raise ValueError("Incomplete tile or glyph set")
            identities = {key: item[key] for key in ("source", "etag", "archiveSize", "minimumZoom", "maximumZoom")}
            if manifest["regions"] and any(manifest[key] != value for key, value in identities.items()):
                raise ValueError("Regional archive identities or zooms differ")
            manifest.update(identities)
            manifest["regions"].append({"id": item["release"], "bounds": item["bounds"],
                                        "manifestSha256": pin["manifestSha256"], "archiveSha256": pin["archiveSha256"]})
            for key, entry in sorted(item["tiles"].items()):
                rel = key + ".pbf"
                if key in manifest["tiles"]:
                    if manifest["tiles"][key] != entry or digest(source / rel) != digest(tree / rel):
                        raise ValueError(f"Conflicting XYZ tile: {key}")
                    overlaps += 1
                else:
                    (tree / rel).parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(source / rel, tree / rel)
                    manifest["tiles"][key] = entry
            for rel in shared:
                dest = tree / rel
                if dest.exists():
                    if digest(source / rel) != digest(dest):
                        raise ValueError(f"Conflicting release asset: {rel}")
                else:
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(source / rel, dest)

        manifest["assets"] = {rel: digest(tree / rel) for rel in shared}
        write_json(tree / "manifest.json", manifest)
        roads = sorted(key for key, entry in manifest["tiles"].items() if entry["roads"] > 0)
        write_json(tree / "coverage.json", {"release": RELEASE, "minZoom": manifest["minimumZoom"],
                                            "maxZoom": manifest["maximumZoom"], "roads": roads})
        expected = {key + ".pbf": entry["sha256"] for key, entry in manifest["tiles"].items()}
        expected.update(manifest["assets"])
        expected.update({name: digest(tree / name) for name in ("coverage.json", "manifest.json")})
        artifact = tree.parent / (RELEASE + ".tar.gz")
        with artifact.open("wb") as raw, gzip.GzipFile(filename="", mode="wb", fileobj=raw, mtime=0) as compressed:
            with tarfile.open(fileobj=compressed, mode="w|") as archive:
                for rel in sorted(expected):
                    path = tree / rel
                    entry = tarfile.TarInfo(rel)
                    entry.size, entry.mode = path.stat().st_size, 0o444
                    with path.open("rb") as stream:
                        archive.addfile(entry, stream)
        with tarfile.open(artifact, "r:gz") as archive:
            actual = {}
            for entry in archive:
                if not entry.isfile() or entry.name not in expected or entry.name in actual:
                    raise ValueError("Unexpected output archive entry")
                with archive.extractfile(entry) as stream:
                    actual[entry.name] = hashlib.file_digest(stream, "sha256").hexdigest()
            if actual != expected:
                raise ValueError("Output artifact failed checksum verification")
        receipt = {"release": RELEASE, "archive": artifact.name, "sha256": digest(artifact),
                   "bytes": artifact.stat().st_size, "tiles": len(manifest["tiles"]),
                   "roadTiles": len(roads), "overlapTiles": overlaps, "glyphs": len(GLYPHS),
                   "tileBytes": sum(entry["bytes"] for entry in manifest["tiles"].values())}
        write_json(tree.parent / "receipt.json", receipt)
        (tree.parent / "SHA256SUMS").write_text(f"{receipt['sha256']}  {artifact.name}\n")
        (tree.parent / ".dockerignore").write_text(f"*\n!{artifact.name}\n")
        tree.parent.rename(output)
        print(json.dumps(receipt))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input_archives", type=Path)
    parser.add_argument("output_directory", type=Path)
    args = parser.parse_args()
    compose(args.input_archives.resolve(), args.output_directory)
