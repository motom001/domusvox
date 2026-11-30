#!/usr/bin/env python3
"""Scan tracked files for personal data (PII) before it reaches the repository.

DomusVox never publishes personal data (see docs/concept/07-guidelines.md).
This check complements gitleaks, which looks for secrets. It looks for:

- e-mail addresses
- phone numbers (international or German style)
- IBANs
- precise GPS coordinates (5+ decimals)
- MAC addresses
- German street addresses ("Musterstraße 12")  # pii-check: ignore
- any literal term from the PII_DENYLIST environment variable

PII_DENYLIST is meant to be a GitHub Actions secret with one term per line,
for example your real name, street or town. The terms are never printed,
so the check can protect data without publishing it.

Usage: python3 scripts/check_pii.py [files...]
Without arguments, all files tracked by git are scanned.
Exit code 1 if something was found.
"""

from __future__ import annotations

import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ALLOWLIST_FILE = ROOT / ".pii-allowlist.txt"

SKIP_SUFFIXES = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".woff", ".woff2", ".pdf"}
SKIP_FILES = {"LICENSE", ".pii-allowlist.txt"}

PATTERNS: dict[str, re.Pattern[str]] = {
    "e-mail address": re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"),
    "phone number": re.compile(
        r"(?<![\w.])(?:\+\d{1,3}[ /-]?\(?\d{2,5}\)?[ /-]?\d{3,}[ -]?\d{0,6}"
        r"|0\d{2,5}[ /-]\d{4,9})(?![\w.])"
    ),
    "IBAN": re.compile(r"\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?\b"),
    "GPS coordinates": re.compile(r"\b-?\d{1,3}\.\d{5,}\s*,\s*-?\d{1,3}\.\d{5,}\b"),
    "MAC address": re.compile(r"\b(?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}\b"),
    "street address": re.compile(
        r"\b[A-ZÄÖÜ][a-zäöüß-]+(?:straße|strasse|str\.|weg|gasse|allee|platz|ring|damm)\s+\d{1,4}[a-z]?\b"
    ),
}

EXAMPLE_DOMAINS = ("example.com", "example.org", "example.net", "users.noreply.github.com")


def load_allowlist() -> set[str]:
    if not ALLOWLIST_FILE.exists():
        return set()
    lines = ALLOWLIST_FILE.read_text(encoding="utf-8").splitlines()
    return {line.strip() for line in lines if line.strip() and not line.startswith("#")}


def load_denylist() -> list[str]:
    raw = os.environ.get("PII_DENYLIST", "")
    return [term.strip() for term in raw.splitlines() if len(term.strip()) >= 3]


def tracked_files() -> list[Path]:
    out = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, check=True)
    return [ROOT / p for p in out.stdout.decode().split("\0") if p]


def is_allowed(kind: str, match: str, allowlist: set[str]) -> bool:
    if match in allowlist:
        return True
    if kind == "e-mail address" and match.lower().endswith(EXAMPLE_DOMAINS):
        return True
    return False


def scan(path: Path, allowlist: set[str], denylist: list[str]) -> list[str]:
    if path.suffix.lower() in SKIP_SUFFIXES or path.name in SKIP_FILES or not path.is_file():
        return []
    try:
        text = path.read_text(encoding="utf-8")
    except UnicodeDecodeError:
        return []
    rel = path.relative_to(ROOT) if path.is_relative_to(ROOT) else path
    findings = []
    for lineno, line in enumerate(text.splitlines(), start=1):
        if "pii-check: ignore" in line:
            continue
        for kind, pattern in PATTERNS.items():
            for m in pattern.finditer(line):
                if not is_allowed(kind, m.group(0), allowlist):
                    findings.append(f"{rel}:{lineno}: possible {kind}: {m.group(0)!r}")
        lowered = line.lower()
        for index, term in enumerate(denylist, start=1):
            if term.lower() in lowered:
                # Never print the term itself: it is the secret we protect.
                findings.append(f"{rel}:{lineno}: matches entry #{index} of PII_DENYLIST")
    return findings


def main(argv: list[str]) -> int:
    allowlist = load_allowlist()
    denylist = load_denylist()
    files = [Path(a).resolve() for a in argv] if argv else tracked_files()
    findings = [f for path in files for f in scan(path, allowlist, denylist)]
    if findings:
        print("Possible personal data found. Remove it, or if it is intentionally public,")
        print("add it to .pii-allowlist.txt or mark the line with 'pii-check: ignore'.\n")
        print("\n".join(findings))
        return 1
    print(f"PII check passed ({len(files)} files, {len(denylist)} denylist terms).")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
