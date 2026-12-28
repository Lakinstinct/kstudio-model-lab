#!/usr/bin/env python3
"""Fail the build when a manifest entry has no licence, no licence link, no credit
line, or no NOTICE row. A model cannot be added silently."""
import json, pathlib, sys

root = pathlib.Path(__file__).resolve().parent.parent
man = json.loads((root / "models/manifest.json").read_text())
notice = (root / "NOTICE").read_text() if (root / "NOTICE").exists() else ""
errors = []
for e in man["models"]:
    if not e.get("licence"):
        errors.append(f"{e['id']}: no licence name")
    if not e.get("licence_url") and e.get("needs") != "open":
        errors.append(f"{e['id']}: no licence link")
    if not e.get("credit"):
        errors.append(f"{e['id']}: no credit line")
    if e["id"] not in notice:
        errors.append(f"{e['id']}: no NOTICE row")
    if e.get("licence_file") and not (root / e["licence_file"]).exists():
        errors.append(f"{e['id']}: licence file {e['licence_file']} missing")
if errors:
    print("licence check failed:")
    for x in errors:
        print("  " + x)
    sys.exit(1)
print(f"licence check passed for {len(man['models'])} models")
