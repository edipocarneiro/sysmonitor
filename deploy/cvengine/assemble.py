"""Build a GPLv3 cvENGINE v1.5.6.1 reporting subset outside the checkout."""
import ast
import hashlib
from pathlib import Path
from urllib.request import urlopen

BASE = "https://raw.githubusercontent.com/hevnsnt/CVEngine/v1.5.6.1/"
MANIFEST = Path(__file__).with_name("sources.sha256")

# Fields needed to join stored matches to the owning project. No job models,
# scheduling, agent APIs, command runners, discovery or target management.
RELATIONS = {
    "Domain": {"id", "name", "project"},
    "Subdomain": {"id", "name", "target_domain"},
    "ScanHistory": {"id", "domain"},
}
MODULES = {
    "dashboard/models.py": (
        "from django.db import models\nfrom django.contrib.auth.models import User\n"
        "from cvengine.crypto_fields import ENCRYPTED_COLUMN_LENGTH, EncryptedCharField",
        "Org LiveProjectManager Project ROLE_ADMIN ROLE_CHOICES OrgMembership ProjectMembership UserProfile ApiToken"),
    "targetApp/models.py": ("from django.db import models\nfrom dashboard.models import Project", "Domain"),
    "startScan/models.py": ("from django.db import models\nfrom targetApp.models import Domain", "Subdomain ScanHistory"),
    "cveFeed/models.py": ("from django.db import models\nfrom django.utils import timezone", "CVEEntry CVEMatch"),
    "agentapi/services.py": ("from tenancy import roles",
                             "ApiError ALL_PROJECTS get_project _project_roles page_args _next_page "
                             "PAGE_SIZE_DEFAULT PAGE_SIZE_MAX MAX_PAGE"),
}


def subset(path, source):
    if path == "agentapi/auth.py":
        # Use the upstream bearer functions directly, without session fallback.
        return source[:source.index("class AgentTokenMiddleware:")]
    if path not in MODULES:
        return source
    imports, names = MODULES[path]
    required = set(names.split())
    output = [imports]
    for node in ast.parse(source).body:
        name = getattr(node, "name", None)
        if isinstance(node, ast.Assign):
            target = node.targets[0]
            name = getattr(target.elts[0] if isinstance(target, ast.Tuple) else target, "id", None)
        if name not in required:
            continue
        required.remove(name)
        if name in RELATIONS:
            node.body = [item for item in node.body if isinstance(item, ast.Assign)
                         and getattr(item.targets[0], "id", None) in RELATIONS[name]]
            if len(node.body) != len(RELATIONS[name]):
                raise ValueError(name)
        elif name == "CVEEntry":
            node.body = [item for item in node.body if not isinstance(item, ast.FunctionDef)]
        output.append(ast.unparse(node))
    if required:
        raise ValueError(required)
    return "\n\n".join(output) + "\n"


if __name__ == "__main__":
    root = Path("vendor")
    root.mkdir()
    for line in MANIFEST.read_text(encoding="ascii").splitlines():
        expected, path = line.split("  ")
        if Path(path).is_absolute() or ".." in Path(path).parts:
            raise ValueError(path)
        url = BASE + ("" if path == "LICENSE" else "web/") + path
        with urlopen(url, timeout=20) as response:
            raw = response.read(512 * 1024)
        if hashlib.sha256(raw).hexdigest() != expected:
            raise ValueError(path)
        destination = root / path
        if path == "LICENSE":
            destination.write_bytes(raw)
            continue
        destination.parent.mkdir(exist_ok=True)
        (destination.parent / "__init__.py").touch()
        code = subset(path, raw.decode())
        compile(code, path, "exec")
        destination.write_text("# cvENGINE v1.5.6.1, Monitor read API selection, 2027-01-01, GPL-3.0\n" + code,
                               encoding="utf-8", newline="\n")
