"""Load the optional, local Compose tour. Only synthetic records are inserted."""
from datetime import datetime, timezone
import json
from pathlib import Path
import subprocess
import time
import urllib.request
from uuid import UUID, uuid5

ROOT = Path(__file__).resolve().parents[1]
COMPOSE = ["docker", "compose", "--env-file", ".env", "-f", "deploy/docker-compose.yml"]


def compose(*args, sql=None):
    result = subprocess.run(COMPOSE + list(args), cwd=ROOT, check=True, input=sql,
                            encoding="utf-8", stdout=subprocess.PIPE if sql else None)
    return result.stdout.strip() if sql else None


def postgres(sql):
    return compose("exec", "-T", "postgres", "sh", "-c",
                   'exec psql -XqAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"', sql=sql)


def wait_for_api():
    for _ in range(60):
        try:
            with urllib.request.urlopen("http://127.0.0.1:8080/actuator/health/readiness", timeout=3) as r:
                if json.load(r)["status"] == "UP":
                    return
        except (OSError, ValueError, KeyError):
            pass
        time.sleep(2)
    raise SystemExit("API not ready. Check Compose logs, then retry python3 deploy/sample_data.py.")


def render(name, values):
    # The only substitutions are typed UUIDs and a UTC epoch, never user text.
    return Path(__file__).with_name(name).read_text(encoding="utf-8").format(**values)


def load():
    wait_for_api()
    identity = postgres("""
        SELECT o.id, u.id, floor(extract(epoch FROM o.created_at)/60)::bigint * 60 FROM organizations o
        JOIN organization_memberships m ON m.organization_id=o.id
        JOIN app_users u ON u.id=m.user_id
        WHERE o.slug='demo' AND u.email='admin@example.test' AND u.platform_role='PLATFORM_ADMIN'
          AND m.role='ADMIN' AND m.status='ACTIVE';
    """)
    if not identity:
        raise SystemExit("Expected the local Demo administrator. No sample data written.")
    org_id, user_id, created = identity.split("|")
    demo, admin = UUID(org_id), UUID(user_id)
    ids = {key: uuid5(demo, "sysmonitor-tour/" + key) for key in (
        "org", "system", "env", "server", "tcp", "http", "north", "billing", "prod", "sync")}
    # Publish the organizations last. A failed history load cannot expose a partial tour.
    existing = postgres(f"SELECT extract(epoch FROM created_at)::bigint FROM organizations WHERE id='{ids['org']}' AND slug='demoworks'")
    if existing:
        end = int(existing)
    else:
        if postgres("SELECT count(*) FROM organizations") != "1":
            raise SystemExit("Use a fresh local demo. Existing organizations were left untouched.")
        end = int(created)
        values = dict(ids, admin=admin, end=end)
        compose("exec", "-T", "clickhouse", "clickhouse-client", "--user", "monitor",
                "--multiquery", sql=render("tour-clickhouse.sql", values))
        postgres(render("tour-postgres.sql", values))
    stamp = datetime.fromtimestamp(end, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    print("Sign in, then open this snapshot:")
    print(f"http://localhost:3000/org/demoworks/investigation?period=15m&slot=6&end={stamp}&focus={ids['tcp']}")


if __name__ == "__main__":
    load()
