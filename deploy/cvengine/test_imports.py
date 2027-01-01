import base64
import json
import unittest

from imports import Rejected, compare, normalize


def read(data, fmt="json"):
    raw = data if isinstance(data, bytes) else json.dumps(data).encode()
    return normalize(base64.b64encode(raw).decode(), fmt)


class ImportTest(unittest.TestCase):
    def test_normalized_formats_and_privacy(self):
        item = {"asset": "private/lib", "cve": "CVE-2099-1111", "severity": "high"}
        expected, duplicates = read({"findings": [item, item]})
        self.assertEqual(duplicates, 1)
        self.assertNotIn("private", str(expected))
        self.assertEqual(read(b'asset,cve,severity\r\nprivate/lib,CVE-2099-1111,HIGH\r\n', "csv")[0], expected)
        self.assertEqual(read(dict(SchemaVersion=2, Results=[dict(Target="private", Class="os-pkgs",
            Vulnerabilities=[dict(PkgName="lib", VulnerabilityID=item["cve"], Severity="HIGH")])]))[0], expected)

    def test_fail_closed(self):
        for bad in (b"not json", b'{"findings":[],"findings":[]}', b'{"results":[]}', b'{"findings":[null]}',
                    b'{"findings":[],"organizationId":"other"}', b'{"findings":[{"asset":"a","cve":"x","severity":"high"}]}',
                    b'{"SchemaVersion":2,"Results":[{"Class":"secret"}]}', b'\xff', b'x'*1048577):
            with self.assertRaises(Rejected):
                read(bad)
        for bad in (b'asset,cve,severity\n', b'a,b,c\n1,2,3', b'asset,cve,severity\nx,CVE-2099-1111,unknown,extra',
                    b'asset,cve,severity\n'+b'x,CVE-2099-1111,low\n'*5001,
                    b'asset,cve,severity\nx,CVE-2099-1111,low\nx,CVE-2099-1111,high'):
            with self.assertRaises(Rejected):
                read(bad, "csv")

    def test_transitions(self):
        changes, totals = compare({"a": "high", "b": "high", "c": "low"},
                                  {"b": "medium", "c": "low", "d": "low"}, 1)
        self.assertEqual([diff for _, diff in changes.values()], ["new", "changed", "unchanged", "resolved"])
        self.assertEqual(totals["active"], 3)
        self.assertEqual(read({"findings": []}), ({}, 0))
