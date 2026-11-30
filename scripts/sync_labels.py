#!/usr/bin/env python3
"""Sync .github/labels.yml to the GitHub repository.

Creates missing labels, updates colour and description, and renames labels
listed under "aliases". Labels that are not in the file are left alone.

Usage: GITHUB_TOKEN=... GITHUB_REPOSITORY=owner/repo python3 scripts/sync_labels.py [--dry-run]
"""

import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

import yaml

API = "https://api.github.com"


def request(method, path, token, body=None):
    data = json.dumps(body).encode() if body is not None else None
    # API is a fixed https:// address, never user input.
    req = urllib.request.Request(API + path, data=data, method=method)  # noqa: S310
    req.add_header("Authorization", f"Bearer {token}")
    req.add_header("Accept", "application/vnd.github+json")
    req.add_header("User-Agent", "domusvox-label-sync")
    if data:
        req.add_header("Content-Type", "application/json")
    with urllib.request.urlopen(req) as resp:  # noqa: S310
        raw = resp.read()
        return json.loads(raw) if raw else None


def existing_labels(repo, token):
    labels, page = {}, 1
    while True:
        batch = request("GET", f"/repos/{repo}/labels?per_page=100&page={page}", token)
        if not batch:
            return labels
        for label in batch:
            labels[label["name"].lower()] = label
        page += 1


def main():
    dry_run = "--dry-run" in sys.argv
    token = os.environ["GITHUB_TOKEN"]
    repo = os.environ["GITHUB_REPOSITORY"]
    path = os.path.join(os.path.dirname(__file__), "..", ".github", "labels.yml")
    with open(path, encoding="utf-8") as fh:
        wanted = yaml.safe_load(fh)

    names = [w["name"].lower() for w in wanted]
    if len(names) != len(set(names)):
        sys.exit("labels.yml contains duplicate names")

    current = existing_labels(repo, token)
    for item in wanted:
        name, color = item["name"], item["color"].lstrip("#").lower()
        desc = item.get("description", "")
        body = {"new_name": name, "color": color, "description": desc}
        source = current.get(name.lower())
        if source is None:
            for alias in item.get("aliases", []):
                source = current.get(alias.lower())
                if source:
                    break
        if source is None:
            print(f"create  {name}")
            if not dry_run:
                request(
                    "POST",
                    f"/repos/{repo}/labels",
                    token,
                    {"name": name, "color": color, "description": desc},
                )
            continue
        if (source["name"], source["color"].lower(), source.get("description") or "") == (
            name,
            color,
            desc,
        ):
            continue
        print(f"update  {source['name']} -> {name}")
        if not dry_run:
            quoted = urllib.parse.quote(source["name"], safe="")
            request("PATCH", f"/repos/{repo}/labels/{quoted}", token, body)


if __name__ == "__main__":
    main()
