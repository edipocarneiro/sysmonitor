"""Generate the initial Flyway migration from the selected Django models, without applying DDL."""
from api import apps
from django.core.checks import run_checks
from django.db import connection

issues = run_checks(databases=["default"])
if issues:
    raise RuntimeError([str(issue) for issue in issues])
with connection.schema_editor(collect_sql=True, atomic=False) as editor:
    for model in apps.get_models():
        editor.create_model(model)
print("\n".join(editor.collected_sql))
