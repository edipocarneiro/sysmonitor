"""Read-only Django application for stored cvENGINE reports. SPDX-License-Identifier: GPL-3.0-only"""
import os
import re
import secrets
from types import SimpleNamespace

from django.apps import apps
from django.conf import settings
from django.core.wsgi import get_wsgi_application
from django.db import connection
from django.http import JsonResponse
from django.urls import path
from django.views.decorators.cache import never_cache

HOST = "reports.example.test"
settings.configure(
    # No sessions, signed cookies, interactive accounts or MFA secrets in this profile.
    SECRET_KEY=secrets.token_urlsafe(64),
    ALLOWED_HOSTS=[HOST], DEBUG=False, ROOT_URLCONF=__name__,
    INSTALLED_APPS=["django.contrib.auth", "django.contrib.contenttypes",
                    "dashboard", "targetApp", "startScan", "cveFeed"],
    DATABASES={"default": {"ENGINE": "django.db.backends.postgresql", "NAME": "cvereports",
                           "HOST": "/var/run/postgresql",
                           "OPTIONS": {"options": "-c statement_timeout=3000 -c lock_timeout=1000"}}},
    MIDDLEWARE=["django.middleware.security.SecurityMiddleware"],
    DEFAULT_AUTO_FIELD="django.db.models.AutoField",
    LOGGING_CONFIG=None, DATA_UPLOAD_MAX_MEMORY_SIZE=4096, DATA_UPLOAD_MAX_NUMBER_FIELDS=6,
)
application = get_wsgi_application()

from agentapi import auth, services
from cveFeed.models import CVEMatch
from tenancy import roles, scope, snapshot

# Upstream's ready hook normally installs scoped managers on every app.
scope.SCOPES = {m._meta.label: scope.SCOPES[m._meta.label] for m in apps.get_models()
                if m._meta.label in scope.SCOPES}
scope.install(apps)


def error(status):
    return JsonResponse({"error": status}, status=status)


def page(request, project, organization_id):
    params = request.GET
    if (set(params) != {"type", "status", "page", "page_size"}
            or any(len(params.getlist(k)) != 1 for k in params)
            or params["type"] != "cve" or params["status"] != "all" or params["page_size"] != "20"
            or not re.fullmatch(r"[1-9][0-9]{0,5}|1000000", params["page"])):
        return error(400)
    number, size = services.page_args(params)
    if organization_id:
        with connection.cursor() as cur:
            source = """ FROM monitor_finding f JOIN monitor_report r
                         ON r.organization_id=f.organization_id AND r.id=f.report_id
                         WHERE f.organization_id=%s AND r.current_report """
            cur.execute("SELECT count(*)" + source, [organization_id])
            total = cur.fetchone()[0]
            cur.execute("""SELECT f.id, f.cve, f.severity, f.diff, r.system_name, r.environment_name,
                                  r.observed_at""" + source + " ORDER BY f.id DESC LIMIT %s OFFSET %s",
                        [organization_id, size, (number - 1) * size])
            results = [dict(type="cve", kind="match", project=project.slug, id=key, title=cve,
                            severity=severity, diff=diff, system=system, environment=env, observedAt=at.isoformat())
                       for key, cve, severity, diff, system, env, at in cur.fetchall()]
        return JsonResponse(dict(results=results, page=number, page_size=size, total=total, count=total,
                                 truncated=False, **services._next_page(total, number, size)))
    matches = CVEMatch.objects.filter(
        subdomain__target_domain__project_id=project.pk,
        subdomain__target_domain__project__org_id=project.org_id,
    ).select_related("cve_entry").order_by("-pk")
    total = matches.count()
    rows = []
    for match in matches[(number - 1) * size:number * size]:
        severity = match.cve_entry.stated_severity.lower()
        rows.append(dict(type="cve", kind="match", project=project.slug, id=match.pk,
                         title=match.cve_entry.cve_id,
                         severity=severity if severity in {"low", "medium", "high", "critical", "info"} else "unknown",
                         diff="resolved" if match.resolved_in_host else match.diff_state or None))
    return JsonResponse(dict(results=rows, page=number, page_size=size, total=total, count=total,
                             truncated=False, **services._next_page(total, number, size)))


@never_cache
def read(request, slug=None):
    if request.method != "GET":
        return error(405)
    raw = auth.bearer_from(request)
    if not raw or len(raw) > 512:
        return error(401)
    token = auth.authenticate(raw)
    if not token:
        return error(401)
    if (not token.read_only or token.scope != auth.SCOPE_FINDINGS or not token.project_id
            or token.user.is_superuser or not auth.request_allowed(token, request)):
        return error(403)
    ctx = SimpleNamespace(user=token.user, token=token)
    with snapshot.activate(token.user) as access, scope.as_user(token.user):
        if access.requires_mfa() or scope.current_allowed() != {token.project_id}:
            return error(403)
        if slug is not None and (slug != token.project.slug or roles.is_reserved_project(slug)):
            return error(404)
        try:
            project, role = services.get_project(ctx, token.project.slug)
        except services.ApiError as exc:
            return error(exc.status)
        if (role != roles.AUDIT or project.pk != token.project_id or not project.org_id
                or project.org.deleting_at or project.org.require_mfa):
            return error(403)
        organization_id = None
        if project.slug.startswith("mon-"):
            with connection.cursor() as cur:
                cur.execute("""SELECT organization_id FROM monitor_binding
                               WHERE token_id=%s AND project_id=%s
                               AND 'mon-' || replace(organization_id::text, '-', '')=%s""",
                            [token.pk, project.pk, project.slug])
                row = cur.fetchone()
            if not row:
                return error(403)
            organization_id = row[0]
        auth.stamp_last_used(token)
        if slug is None:
            if request.GET:
                return error(400)
            return JsonResponse({"projects": services._project_roles(ctx), "token": {"read_only": True}})
        return page(request, project, organization_id)


urlpatterns = [
    path("api/v1/me", read),
    path("api/v1/projects/<slug:slug>/findings", read),
]
