"""CI smoke test for a disposable installation. Changes the initial password."""
import http.cookiejar
import json
import os
from pathlib import Path
import secrets
import subprocess
import urllib.parse
import urllib.request

from sample_data import postgres

BASE = "http://localhost:3000/api/v1/"
env = dict(line.split("=", 1) for line in Path(".env").read_text().splitlines() if line)
client = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))


def post(path, body):
    token = json.load(client.open(BASE + "auth/csrf", timeout=10))["token"]
    request = urllib.request.Request(BASE + "auth/" + path, data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "X-XSRF-TOKEN": token})
    with client.open(request, timeout=10) as response:
        assert 200 <= response.status < 300


def login(password):
    post("login", dict(email=env["APP_BOOTSTRAP_ADMIN_EMAIL"], password=password))


if __name__ == "__main__":
    if os.environ.get("GITHUB_ACTIONS") != "true":
        raise SystemExit("Run only in disposable CI.")
    initial = env["APP_BOOTSTRAP_ADMIN_PASSWORD"]
    new = secrets.token_urlsafe(24)
    login(initial)
    post("password/change", dict(currentPassword=initial, newPassword=new))
    login(new)
    url = Path("tour-url.txt").read_text().strip()
    query = urllib.parse.urlsplit(url).query
    api = BASE + "orgs/demoworks/investigation?" + query
    data = json.load(client.open(api, timeout=15))
    assert data["historyAvailable"] and len(data["deployments"]) == 1
    assert len(data["incidents"]) == 1
    assert {s["kind"] for s in data["sources"]} == {"TCP", "HTTP", "EVENT", "SERVER"}
    for kind, first in [("TCP", 3), ("HTTP", 5)]:
        rows = [r for r in data["samples"] if r["kind"] == kind]
        assert len(rows) == 14 and all(r["slot"] != 2 for r in rows)
        assert sorted(r["slot"] for r in rows if r["failures"]) == list(range(first, 11))
    assert sum(r["count"] for r in data["samples"] if r["kind"] == "EVENT") == 15
    assert sum(r["count"] for r in data["samples"] if r["kind"] == "SERVER") == 15
    assert postgres("SELECT count(*) FROM organizations") == "3"
    print("Verified authentication, sample coverage, incident and impact links.")
    server = next(s["id"] for s in data["sources"] if s["kind"] == "SERVER")
    subprocess.run(["node", "deploy/capture-tour.cjs"], check=True, text=True,
                   input=json.dumps(dict(email=env["APP_BOOTSTRAP_ADMIN_EMAIL"], password=new,
                                         snapshot=url, server=server)))
