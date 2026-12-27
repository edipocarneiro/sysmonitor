"""Create a local demo configuration without printing or overwriting secrets."""
import base64
import os
from pathlib import Path
import secrets

root = Path(__file__).resolve().parent
values = {
    "POSTGRES_PASSWORD": secrets.token_hex(24),
    "CLICKHOUSE_PASSWORD": secrets.token_hex(24),
    "APP_ALERT_ENCRYPTION_KEY": base64.b64encode(secrets.token_bytes(32)).decode(),
    "APP_BOOTSTRAP_ADMIN_PASSWORD": secrets.token_urlsafe(24),
}
lines = (root / ".env.example").read_text(encoding="utf-8").splitlines()
try:
    fd = os.open(root / ".env", os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
except FileExistsError:
    raise SystemExit(".env already exists. No files were changed.")
with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as out:
    for line in lines:
        key, _, default = line.partition("=")
        out.write(f"{key}={values.get(key, default)}\n")
print("Local settings saved in .env. See the README for sign-in instructions.")
