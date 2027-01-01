"""Apply provider-only Flyway migrations as root on the test host. Runtime uses peer auth."""
import os
import secrets
import subprocess
from pathlib import Path

if os.getuid() != 0 or not Path("db/V1__report_models.sql").is_file():
    raise RuntimeError("Run from a trusted release directory as root")

psql = ["sudo", "-u", "postgres", "psql", "-X", "-v", "ON_ERROR_STOP=1", "-d", "postgres", "-c"]
secret = secrets.token_urlsafe(48)
try:
    # psql hashes before transmission. There is no persistent TCP login.
    subprocess.run(psql + [r"\password cveowner"], input=(secret + "\n") * 2,
                   text=True, check=True, start_new_session=True)
    subprocess.run(["java", "-Xmx160m", "-cp", "/opt/monitor-cvengine/migration/BOOT-INF/lib/*",
                    "Migrate.java"], check=True, env={"PATH": "/usr/bin:/bin", "MIGRATION_PASSWORD": secret})
finally:
    subprocess.run(psql + ["ALTER ROLE cveowner PASSWORD NULL"], check=True)
