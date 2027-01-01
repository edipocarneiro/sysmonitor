"""Local-only management socket. The web workers cannot use it."""
import hashlib
import json
import os
import re
import socketserver
from datetime import datetime, timedelta
from uuid import UUID, uuid4

import api  # initializes the selected Django application
from dashboard.models import ApiToken, Org, Project, ProjectMembership, User
from django.db import close_old_connections, connection, transaction
from django.utils import timezone
from psycopg2.extras import execute_values

from imports import Rejected, compare, normalize


def project_slug(org):
    return "mon-" + org.hex


def provision(cur, org):
    slug = project_slug(org)
    tenant = Org.objects.create(slug=slug, name=slug)
    project = Project.objects.create(slug=slug, org=tenant, name=slug, insert_date=timezone.now())
    user = User.objects.create_user(slug)
    ProjectMembership.objects.create(user=user, project=project, role="audit")
    cur.execute("""INSERT INTO monitor_binding(organization_id,project_id,user_id,revision)
                   VALUES (%s,%s,%s,%s)""", [org, project.pk, user.pk, uuid4()])


def state(cur, org):
    cur.execute("""SELECT revision, token_id, changed_at, ciphertext, user_id, project_id
                   FROM monitor_binding WHERE organization_id=%s""", [org])
    row = cur.fetchone()
    if not row:
        return {"enabled": False}
    return dict(revision=str(row[0]), enabled=row[1] is not None, tokenId=row[1], changedAt=row[2].isoformat(),
                ciphertext=row[3], user=row[4], projectId=row[5], project=project_slug(org))


def credential(cur, org, saved, data):
    if saved["enabled"]:
        updated = ApiToken.objects.filter(pk=saved["tokenId"], project_id=saved["projectId"], user_id=saved["user"]).update(revoked=True)
        if updated != 1:
            raise Rejected("revision")
    token_id = ciphertext = None
    if data["action"] != "revoke":
        digest, ciphertext = data["keyHash"], data["ciphertext"]
        if not re.fullmatch("[0-9a-f]{64}", digest) or not 40 <= len(ciphertext) <= 1024:
            raise Rejected("format")
        token_id = ApiToken.objects.create(
            user_id=saved["user"], project_id=saved["projectId"], name="Monitor", key_hash=digest,
            read_only=True, scope="findings", prefix="cve_", suffix="").pk
    cur.execute("""UPDATE monitor_binding SET revision=%s, changed_at=now(), token_id=%s, ciphertext=%s
                   WHERE organization_id=%s""", [uuid4(), token_id, ciphertext, org])
    return {"ok": True}


def history(cur, org, page):
    if not 1 <= page <= 1000000:
        raise Rejected("format")
    cur.execute("""SELECT system_name, environment_name, observed_at, imported_at, summary
                   FROM monitor_report WHERE organization_id=%s
                   ORDER BY imported_at DESC, id LIMIT 11 OFFSET %s""", [org, (page - 1) * 10])
    rows = cur.fetchall()
    return dict(hasMore=len(rows) > 10, items=[
        dict(system=s, environment=e, observedAt=at.isoformat(), importedAt=when.isoformat(),
             **(json.loads(summary) if isinstance(summary, str) else summary))
        for s, e, at, when, summary in rows[:10]])


def ingest(cur, org, data, normalized):
    env, system = UUID(data["environmentId"]), UUID(data["systemId"])
    observed = datetime.fromisoformat(data["observedAt"])
    if not observed.tzinfo or observed.year < 1970 or observed > timezone.now() + timedelta(minutes=5):
        raise Rejected("date")
    entries, duplicates = normalized
    cur.execute("""SELECT id, observed_at, digest FROM monitor_report
                   WHERE organization_id=%s AND environment_id=%s AND current_report""", [org, env])
    prior = cur.fetchone()
    digest = hashlib.sha256(json.dumps(sorted(entries.items())).encode()).hexdigest()
    if prior and observed <= prior[1]:
        if prior[1] == observed and prior[2] == digest:
            return {"duplicate": True}
        raise Rejected("date")
    previous = {}
    if prior:
        cur.execute("""SELECT asset_hash, cve, severity FROM monitor_finding
                       WHERE organization_id=%s AND report_id=%s AND diff <> 'resolved'""", [org, prior[0]])
        previous = {(key, cve): severity for key, cve, severity in cur.fetchall()}
    changes, counts = compare(entries, previous, duplicates)
    # Bind confirmation to this exact snapshot, scope, version and predecessor.
    proof = hashlib.sha256(json.dumps([str(org), str(env), str(system), data["revision"], data["observedAt"],
                                       digest, duplicates, str(prior[0]) if prior else None]).encode()).hexdigest()
    if data["action"] == "preview":
        return dict(**counts, proof=proof, system=data["system"], environment=data["environment"])
    if data.get("proof") != proof:
        raise Rejected("revision")
    if prior:
        cur.execute("UPDATE monitor_report SET current_report=false WHERE organization_id=%s AND id=%s",
                    [org, prior[0]])
    report = uuid4()
    cur.execute("""INSERT INTO monitor_report(id,organization_id,environment_id,system_id,system_name,
                   environment_name,observed_at,digest,summary) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                [report, org, env, system, data["system"], data["environment"], observed, digest, json.dumps(counts)])
    if changes:
        execute_values(cur.cursor, """INSERT INTO monitor_finding
            (organization_id,report_id,asset_hash,cve,severity,diff) VALUES %s""",
            [(org, report, key, cve, severity, diff) for (key, cve), (severity, diff) in changes.items()],
            page_size=500)
    return counts


def dispatch(data):
    org, action = UUID(data["organizationId"]), data["action"]
    parsed = normalize(data["file"], data["format"]) if action in ("preview", "import") else None
    with transaction.atomic(), connection.cursor() as cur:
        if action == "state":
            return state(cur, org)
        if action == "history":
            return history(cur, org, data["page"])
        cur.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", [str(org)])
        saved = state(cur, org)
        if saved.get("revision") != data.get("revision"):
            raise Rejected("revision")
        if action == "activate" and not saved["enabled"]:
            if not saved.get("revision"):
                provision(cur, org)
                saved = state(cur, org)
            return credential(cur, org, saved, data)
        if not saved["enabled"]:
            raise Rejected("revision")
        if action in ("rotate", "revoke"):
            return credential(cur, org, saved, data)
        if parsed is not None:
            return ingest(cur, org, data, parsed)
        raise Rejected("format")


class Handler(socketserver.StreamRequestHandler):
    timeout = 5

    def handle(self):
        close_old_connections()
        try:
            line = self.rfile.readline(1500000)
            if not line.endswith(b"\n"):
                raise Rejected("limit")
            result = dispatch(json.loads(line))
        except Rejected as e:
            result = {"error": e.code}
        except (ValueError, KeyError, TypeError, AttributeError):
            result = {"error": "format"}
        except Exception as e:
            print("cvENGINE management failure", type(e).__name__, flush=True)
            result = {"error": "unavailable"}
        finally:
            close_old_connections()
        self.wfile.write(json.dumps(result).encode() + b"\n")


if __name__ == "__main__":
    os.umask(0o117)
    with socketserver.UnixStreamServer("/run/monitor-cve-bridge/api.sock", Handler) as server:
        server.serve_forever()
