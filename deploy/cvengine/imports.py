"""Normalize complete, offline inventories. Never retain the raw file or asset names."""
import base64
import binascii
import csv
import hashlib
import io
import json
import re

SEVERITIES = {"critical", "high", "medium", "low", "info", "unknown"}
LIMIT = 5000


class Rejected(Exception):
    def __init__(self, code):
        self.code = code


def unique_fields(fields):
    result = dict(fields)
    if len(result) != len(fields):
        raise Rejected("format")
    return result


def rows(text, fmt):
    if fmt == "csv":
        source = csv.reader(io.StringIO(text, newline=""), strict=True)
        if next(source, None) != ["asset", "cve", "severity"]:
            raise Rejected("format")
        yield from source
        return
    if fmt != "json":
        raise Rejected("format")
    data = json.loads(text, object_pairs_hook=unique_fields)
    if not isinstance(data, dict):
        raise Rejected("format")
    if set(data) == {"findings"} and isinstance(data["findings"], list):
        for row in data["findings"]:
            if not isinstance(row, dict) or set(row) != {"asset", "cve", "severity"}:
                raise Rejected("format")
            yield row["asset"], row["cve"], row["severity"]
    elif data.get("SchemaVersion") == 2 and isinstance(data.get("Results"), list) and data["Results"]:
        # Trivy JSON. A target without package results must not clear past CVEs.
        for group in data["Results"]:
            if (group["Class"] not in ("os-pkgs", "lang-pkgs") or not isinstance(group["Target"], str)
                    or not group["Target"].strip() or not isinstance(group.get("Vulnerabilities", []), list)):
                raise Rejected("format")
            for item in group.get("Vulnerabilities", []):
                if not isinstance(item["PkgName"], str) or not item["PkgName"].strip():
                    raise Rejected("format")
                yield group["Target"] + "/" + item["PkgName"], item["VulnerabilityID"], item["Severity"]
    else:
        raise Rejected("format")


def normalize(encoded, fmt):
    try:
        content = base64.b64decode(encoded, validate=True)
        if len(content) > 1048576:
            raise Rejected("limit")
        entries = {}
        count = 0
        for count, (asset, cve, severity) in enumerate(rows(content.decode("utf-8-sig"), fmt), 1):
            if count > LIMIT:
                raise Rejected("limit")
            if not all(isinstance(s, str) for s in (asset, cve, severity)):
                raise Rejected("format")
            asset, cve, severity = asset.strip(), cve.strip().upper(), severity.strip().lower()
            if not 1 <= len(asset) <= 512 or not asset.isprintable() or severity not in SEVERITIES \
                    or not re.fullmatch(r"CVE-[0-9]{4}-[0-9]{4,12}", cve):
                raise Rejected("format")
            key = hashlib.sha256(asset.encode()).hexdigest(), cve
            if entries.setdefault(key, severity) != severity:
                raise Rejected("conflict")
        if not entries and fmt != "json":
            raise Rejected("empty")
        return entries, count - len(entries)
    except (binascii.Error, UnicodeError, ValueError, TypeError, KeyError, csv.Error, RecursionError):
        raise Rejected("format") from None


def compare(current, previous, duplicates):
    changes = {}
    counts = dict(new=0, changed=0, unchanged=0, resolved=0, duplicates=duplicates, active=len(current))
    for key in sorted(current.keys() | previous.keys()):
        if key not in current:
            diff = "resolved"
        elif key not in previous:
            diff = "new"
        else:
            diff = "unchanged" if current[key] == previous[key] else "changed"
        counts[diff] += 1
        changes[key] = (current.get(key, previous.get(key)), diff)
    return changes, counts
